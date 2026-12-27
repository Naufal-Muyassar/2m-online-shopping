import { reducedMotion } from "./motion";

// The POS's theme change (pos/apps/web/src/lib/theme-wave.ts), so both products switch the same way: a wave spreads from
// the pressed control and the page in its new colours is cut out along its edge. The CSS is in the preset
// (`.theme-switching`, `.theme-wave`).
// - No view transitions, or less motion asked for: the colours change at once.
// - A device that stutters: a short fade for the rest of the session.
const DURATION = 2200;
const AMPLITUDE = 24;
const POINTS = 240;
const STEPS = 48;
const LITE_KEY = "2m.theme_lite";
// A mean gap between frames above this (ms) counts as stuttering, about 30 fps.
const SLOW_FRAME = 34;

interface Wave {
  x: number;
  y: number;
  max: number;
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2) * 0.7 + t * 0.3;

// The edge at time t: a growing circle with ripples that travel along it.
function outline(t: number, w: Wave, lag = 0): [number, number][] {
  const base = w.max * ease(t) - lag;
  const amplitude = AMPLITUDE * Math.min(1, Math.max(0, base) / 220);
  const s = (t * DURATION) / 1000;
  return Array.from({ length: POINTS }, (_, i) => {
    const a = (i / POINTS) * Math.PI * 2;
    const ripple = 0.55 * Math.sin(9 * a + 3.2 * s) + 0.3 * Math.sin(16 * a - 4.6 * s + 1) + 0.15 * Math.sin(27 * a + 6 * s + 2);
    const r = Math.max(0, base + amplitude * ripple);
    return [w.x + Math.cos(a) * r, w.y + Math.sin(a) * r];
  });
}

const CREST = [
  { lag: 0, width: 3, alpha: 0.9 },
  { lag: 9, width: 18, alpha: 0.22 },
  { lag: 46, width: 7, alpha: 0.26 },
  { lag: 92, width: 4, alpha: 0.15 },
];

// The bright line on the edge, followed by ripples that thin out.
function drawCrest(c: CanvasRenderingContext2D, t: number, w: Wave, dark: boolean) {
  c.clearRect(0, 0, window.innerWidth, window.innerHeight);
  const fade = Math.min(1, t * 8) * Math.min(1, (1 - t) * 6);
  for (const { lag, width, alpha } of CREST) {
    if (w.max * ease(t) - lag < 4) continue;
    c.beginPath();
    outline(t, w, lag).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.lineWidth = width;
    const rgb = lag ? (dark ? "130,160,255" : "56,99,225") : dark ? "170,190,255" : "255,255,255";
    c.strokeStyle = `rgba(${rgb},${alpha * fade})`;
    c.stroke();
  }
}

const CARDS = ":is(.card, .list, .metric, .product-card)";

// Cards in view are lifted for a moment as the wave passes under them.
function bob(w: Wave): Animation[] {
  const lift = 3 + AMPLITUDE * 0.22;
  return [...document.querySelectorAll<HTMLElement>(`main ${CARDS}`)]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ el, r }) => r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.height <= 480 && !el.parentElement?.closest(CARDS))
    .slice(0, 24)
    .map(({ el, r }) => {
      const distance = Math.hypot(r.left + r.width / 2 - w.x, r.top + r.height / 2 - w.y);
      let t = 0;
      while (t < 1 && w.max * ease(t) < distance) t += 0.02;
      return el.animate(
        [
          { transform: "none" },
          { transform: `translateY(${-lift}px)`, offset: 0.35 },
          { transform: `translateY(${lift * 0.35}px)`, offset: 0.7 },
          { transform: "none" },
        ],
        { duration: 620, delay: t * DURATION, easing: "ease-in-out" },
      );
    });
}

function isLite() {
  try {
    return sessionStorage.getItem(LITE_KEY) === "1";
  } catch {
    return false;
  }
}

function markLite() {
  try {
    sessionStorage.setItem(LITE_KEY, "1");
  } catch {
    // storage blocked: the next change tries the wave again
  }
}

function makeCanvas() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement("canvas");
  canvas.className = "theme-wave";
  canvas.setAttribute("aria-hidden", "true");
  canvas.width = window.innerWidth * ratio;
  canvas.height = window.innerHeight * ratio;
  document.body.append(canvas);
  canvas.getContext("2d")?.scale(ratio, ratio);
  return canvas;
}

let running: { stop: () => void } | null = null;

// Runs `apply`, which sets the colours, exactly once.
export async function waveTheme(origin: Element, dark: boolean, apply: () => void): Promise<void> {
  running?.stop();
  const root = document.documentElement;
  if (typeof document.startViewTransition !== "function" || reducedMotion()) return apply();

  const lite = isLite();
  const box = origin.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const reach = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const wave: Wave = { x, y, max: reach + AMPLITUDE + 100 };

  root.classList.add("theme-switching");
  root.classList.toggle("theme-switching-lite", lite);
  const canvas = lite ? null : makeCanvas();
  let frame = 0;
  let cards: Animation[] = [];
  let clip: Animation | undefined;

  const transition = document.startViewTransition(apply);
  const me = {
    stop: () => {
      for (const card of cards) card.cancel();
      transition.skipTransition();
    },
  };
  running = me;
  try {
    await transition.ready;
    const context = canvas?.getContext("2d");
    if (context) {
      // On a phone the picture of the page also covers the browser's address bar, so its corner is not the page's corner.
      // The canvas sits exactly on the page: where its picture starts is the shift that keeps the wave on the button.
      const shift = new DOMMatrix(getComputedStyle(root, "::view-transition-group(theme-wave)").transform);
      const cutOut: Wave = { ...wave, x: x + shift.m41, y: y + shift.m42 };
      const clipPath = Array.from({ length: STEPS + 1 }, (_, i) => `polygon(${outline(i / STEPS, cutOut).map(([px, py]) => `${px.toFixed(1)}px ${py.toFixed(1)}px`).join(",")})`);
      const cut = root.animate({ clipPath }, { duration: DURATION, fill: "both", pseudoElement: "::view-transition-new(root)" });
      clip = cut;
      // Paused and moved by hand: left to finish by itself, Chromium sometimes shows the first shape (the whole old
      // theme) for one frame at the end.
      cut.pause();
      cards = bob(wave);
      let frames = 0;
      let first = 0;
      const step = (now: number) => {
        if (first) frames++;
        else first = now;
        const t = Math.min(1, (now - first) / DURATION);
        cut.currentTime = t * DURATION;
        drawCrest(context, t, wave, dark);
        if (t < 1) {
          frame = requestAnimationFrame(step);
          return;
        }
        if ((now - first) / frames > SLOW_FRAME) markLite();
        // The new colours cover the page by now.
        transition.skipTransition();
      };
      frame = requestAnimationFrame(step);
    }
    await transition.finished;
  } catch {
    // Skipped by another press or a hidden tab: the colours have changed all the same.
  }
  cancelAnimationFrame(frame);
  // Otherwise the last shape would carry over into the next change.
  clip?.cancel();
  canvas?.remove();
  if (running === me) {
    running = null;
    root.classList.remove("theme-switching", "theme-switching-lite");
  }
}
