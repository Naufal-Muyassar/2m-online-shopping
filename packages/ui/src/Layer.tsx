import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useLeave } from "./motion";

// A floating element on <body>: an ancestor's transform or backdrop-filter would otherwise trap a fixed child.
// It plays its closing animation by itself when React removes it.
export const Layer = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function Layer(props, outer) {
  const ref = useRef<HTMLDivElement>(null);
  useImperativeHandle(outer, () => ref.current!, []);
  useLeave(ref);
  return createPortal(<div ref={ref} {...props} />, document.body);
});

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

// What a modal owes the keyboard: focus goes in, Tab stays in, Escape closes, and focus returns to the opener.
// The page behind does not scroll meanwhile.
export function useModal(panel: RefObject<HTMLElement>, onClose?: () => void) {
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const el = panel.current;
    // An autoFocus field inside has already taken the focus.
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    return () => {
      // Next tick: the closing click may move focus itself, and then that choice stands.
      queueMicrotask(() => {
        if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
      });
    };
  }, [panel, opener]);

  // The focused button may have left with its step, and focus with it: keep the keyboard working from <body> too.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (document.activeElement !== document.body) return;
      if (e.key === "Escape") close.current?.();
      if (e.key === "Tab") panel.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [panel]);

  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  // For the panel's onKeyDown. A menu opened from inside handles its own Escape and stops it there.
  return (e: KeyboardEvent) => {
    if (e.key === "Escape" && close.current) {
      e.stopPropagation();
      close.current();
      return;
    }
    const el = panel.current;
    // A menu portalled out of the panel still bubbles here through React; it has its own Tab rule.
    if (e.key !== "Tab" || !el?.contains(e.target as Node)) return;
    const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return e.preventDefault();
    const at = document.activeElement;
    if (e.shiftKey ? at === first || at === el : at === last) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };
}
