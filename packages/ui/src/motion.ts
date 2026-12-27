import { useLayoutEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Same curve as `ease.settle` in the preset, for the few moves that run from script.
const SETTLE = "cubic-bezier(0.32, 0.72, 0, 1)";

interface ThumbBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Tracks the active element inside `container`, so a thumb can slide to it on either axis.
export function useThumb(container: RefObject<HTMLElement>, selector: string, dep: unknown) {
  const [box, setBox] = useState<ThumbBox | null>(null);
  const [ready, setReady] = useState(false);
  const placed = box !== null;

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const measure = () => {
      const active = root.querySelector<HTMLElement>(selector);
      // Offsets are per positioned ancestor, so add them up when the active element sits deeper (an icon in a tab).
      let x = 0;
      let y = 0;
      for (let el = active; el && el !== root; el = el.offsetParent as HTMLElement | null) {
        x += el.offsetLeft;
        y += el.offsetTop;
      }
      const next = active && active.offsetWidth > 0 ? { x, y, width: active.offsetWidth, height: active.offsetHeight } : null;
      setBox((old) => (old && next && old.x === next.x && old.y === next.y && old.width === next.width && old.height === next.height ? old : next));
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(root);
    return () => resize.disconnect();
  }, [container, selector, dep]);

  // The first position is placed without a transition, so the thumb does not fly in on load or after a page with no
  // current item.
  useLayoutEffect(() => {
    if (!placed) return setReady(false);
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, [placed]);

  const style = box ? { width: box.width, height: box.height, transform: `translate3d(${box.x}px, ${box.y}px, 0)` } : { opacity: 0 };
  return { style, ready };
}

// Offset for `.swap-in`: new content enters from the side of the tab that was clicked.
export function useSwapX(index: number): string {
  const previous = useRef(index);
  const direction = useRef("0px");
  if (index !== previous.current) {
    direction.current = index > previous.current ? "16px" : "-16px";
    previous.current = index;
  }
  return direction.current;
}

export interface PageMotion {
  // Where the new page comes from, in px. Zero on both axes means no move at all.
  x?: number;
  y?: number;
  // A page opened by going forward starts at its top; going back leaves the position to the browser.
  toTop?: boolean;
}

// Moves the page in whenever `pageKey` changes. It animates the wrapper instead of remounting it, starts part-visible
// so a change never shows an empty frame, and leaves no transform behind that would trap fixed children.
// Pass `memory` when the wrapper itself is replaced between two frames (with and without navigation bars).
export function usePageMotion(
  ref: RefObject<HTMLElement>,
  pageKey: string,
  motionFor: (from: string) => PageMotion | null,
  memory?: MutableRefObject<string>,
) {
  const own = useRef(pageKey);
  const previous = memory ?? own;
  const running = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    if (previous.current === pageKey) return;
    const motion = motionFor(previous.current);
    previous.current = pageKey;
    if (!motion) return;
    if (motion.toTop) window.scrollTo({ top: 0, behavior: "instant" });
    const { x = 0, y = 0 } = motion;
    if ((x === 0 && y === 0) || reducedMotion()) return;
    running.current?.cancel();
    running.current =
      ref.current?.animate(
        [
          { opacity: 0.35, transform: `translate3d(${x}px, ${y}px, 0)` },
          { opacity: 1, transform: "none" },
        ],
        { duration: 300, easing: SETTLE },
      ) ?? null;
    // `motionFor` is read at the moment of the change; a new closure alone is not a page change.
  }, [pageKey]);
}

// Plays the closing animation of a layer React has just removed: the detached node goes back for a moment, inert, with
// `.is-leaving`. Callers keep the plain `{open && <Layer />}`.
export function useLeave(ref: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    return () => {
      const scrolled = [node, ...node.querySelectorAll<HTMLElement>("*")].filter((el) => el.scrollTop > 0).map((el) => [el, el.scrollTop] as const);
      queueMicrotask(() => {
        // Still in the page: StrictMode re-ran the effect, nothing was closed.
        if (node.isConnected || reducedMotion()) return;
        node.classList.add("is-leaving");
        node.inert = true;
        node.setAttribute("aria-hidden", "true");
        document.body.append(node);
        for (const [el, top] of scrolled) el.scrollTop = top;
        const done = () => node.remove();
        node.addEventListener("animationend", (e) => e.target === node && done());
        window.setTimeout(done, 400);
      });
    };
  }, [ref]);
}
