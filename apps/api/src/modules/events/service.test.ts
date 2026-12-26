import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hasDue = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock("./repo", () => ({ hasDue }));
vi.mock("../../shared/db", () => ({ pool: {}, withTransaction: vi.fn(async () => 1) }));

import { withTransaction } from "../../shared/db";
import { startOutboxLoop, wakeOutbox } from "./service";

let loop: { stop: () => void };

beforeEach(() => {
  vi.useFakeTimers();
  hasDue.mockReset().mockResolvedValue(false);
  vi.mocked(withTransaction).mockClear();
  loop = startOutboxLoop(1000);
});

afterEach(() => {
  loop.stop();
  vi.useRealTimers();
});

describe("outbox loop", () => {
  it("polls less and less while there is nothing to do, and opens no transaction", async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    // At 0, 2, 6 s, then every 5 s; polling every second would be 61.
    expect(hasDue).toHaveBeenCalledTimes(13);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("picks up an event of this process within a second", async () => {
    await vi.advanceTimersByTimeAsync(30_000);
    hasDue.mockResolvedValueOnce(true);
    wakeOutbox();
    await vi.advanceTimersByTimeAsync(1000);
    expect(withTransaction).toHaveBeenCalledTimes(1);
  });

  it("is not postponed by a steady stream of events", async () => {
    await vi.advanceTimersByTimeAsync(30_000);
    hasDue.mockClear();
    for (let i = 0; i < 50; i++) {
      wakeOutbox();
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(hasDue.mock.calls.length).toBeGreaterThanOrEqual(8);
  });

  it("stops", async () => {
    loop.stop();
    hasDue.mockClear();
    wakeOutbox();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(hasDue).not.toHaveBeenCalled();
  });
});
