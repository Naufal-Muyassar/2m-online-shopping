"""Circuit breaker, local rate limit and response cache for the AI providers (WP-14b).

All state lives in this process: it is gone when the free instance sleeps, which is accepted.
Sync routes run in a thread pool, so every check-then-act happens under a lock.
"""

import threading
import time
from collections import OrderedDict, deque
from collections.abc import Callable
from typing import Any

Clock = Callable[[], float]

DAY = 86_400.0
MINUTE = 60.0


class CircuitBreaker:
    """CLOSED until `max_failures` in a row, then OPEN; after the cooldown exactly one probe goes through."""

    def __init__(
        self,
        clock: Clock = time.monotonic,
        max_failures: int = 3,
        cooldown: float = 30.0,
        max_cooldown: float = 600.0,
        quota_cooldown: float = 900.0,
    ) -> None:
        self._clock = clock
        self._max_failures = max_failures
        self._base_cooldown = cooldown
        self._max_cooldown = max_cooldown
        self._quota_cooldown = quota_cooldown
        self._lock = threading.Lock()
        self._reset()

    def _reset(self) -> None:
        self._failures = 0
        self._cooldown = self._base_cooldown
        self._open_until: float | None = None
        self._probing = False

    def allow(self) -> bool:
        """Every True must be answered by success(), failure(), quota() or release()."""
        with self._lock:
            if self._open_until is None:
                return True
            if self._probing or self._clock() < self._open_until:
                return False
            self._probing = True
            return True

    def release(self) -> None:
        """The allowed call was never made."""
        with self._lock:
            self._probing = False

    def success(self) -> None:
        with self._lock:
            self._reset()

    def failure(self) -> None:
        with self._lock:
            if self._probing:
                self._probing = False
                self._cooldown = min(self._cooldown * 2, self._max_cooldown)
                self._open_until = self._clock() + self._cooldown
            elif self._open_until is None:
                self._failures += 1
                if self._failures >= self._max_failures:
                    self._open_until = self._clock() + self._cooldown

    def quota(self, retry_after: float | None = None) -> None:
        """Out of quota opens at once: asking again would only be refused again."""
        with self._lock:
            self._probing = False
            self._open_until = self._clock() + (retry_after or self._quota_cooldown)

    @property
    def is_open(self) -> bool:
        with self._lock:
            return self._open_until is not None and self._clock() < self._open_until


class RateLimiter:
    """Requests per minute and per day, kept below the provider's free tier. 0 means no limit."""

    def __init__(self, rpm: int = 0, rpd: int = 0, clock: Clock = time.monotonic) -> None:
        self._rpm = rpm
        self._rpd = rpd
        self._clock = clock
        self._calls: deque[float] = deque()
        self._lock = threading.Lock()

    def _full(self, now: float) -> bool:
        while self._calls and now - self._calls[0] >= DAY:
            self._calls.popleft()
        if self._rpd and len(self._calls) >= self._rpd:
            return True
        return bool(self._rpm) and sum(now - at < MINUTE for at in self._calls) >= self._rpm

    def try_acquire(self) -> bool:
        with self._lock:
            now = self._clock()
            if self._full(now):
                return False
            if self._rpm or self._rpd:
                self._calls.append(now)
            return True

    @property
    def exhausted(self) -> bool:
        with self._lock:
            return self._full(self._clock())


class ResponseCache:
    """Small LRU with a time to live."""

    def __init__(self, clock: Clock = time.monotonic, size: int = 500, ttl: float = DAY) -> None:
        self._clock = clock
        self._size = size
        self._ttl = ttl
        self._entries: OrderedDict[str, tuple[float, Any]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str) -> Any | None:
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            if self._clock() - entry[0] >= self._ttl:
                del self._entries[key]
                return None
            self._entries.move_to_end(key)
            return entry[1]

    def put(self, key: str, value: Any) -> None:
        with self._lock:
            self._entries[key] = (self._clock(), value)
            self._entries.move_to_end(key)
            while len(self._entries) > self._size:
                self._entries.popitem(last=False)
