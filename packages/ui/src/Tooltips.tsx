import { useEffect } from "react";

const DELAY = 380;
// Moving on to a neighbour shows its name at once.
const WARM = 400;
const GAP = 8;
const EDGE = 8;

// Replaces the browser's `title` bubble. Mount it once per app; any element with `data-tip` then shows its text on
// hover and on keyboard focus, never on touch. `data-tip-side="right"` puts it beside instead of above.
// The text is a hint for sighted users: an icon-only control still needs its `aria-label`.
export function Tooltips() {
  useEffect(() => {
    const tip = document.createElement("div");
    tip.className = "tooltip";
    tip.setAttribute("aria-hidden", "true");
    document.body.append(tip);
    let target: Element | null = null;
    let timer = 0;
    let hiddenAt = 0;

    const show = () => {
      const text = target?.getAttribute("data-tip");
      if (!target?.isConnected || !text) return;
      tip.textContent = text;
      const r = target.getBoundingClientRect();
      const { offsetWidth: w, offsetHeight: h } = tip;
      const beside = target.getAttribute("data-tip-side") === "right";
      const below = !beside && r.top - h - GAP < EDGE;
      const x = beside ? r.right + GAP : r.left + r.width / 2 - w / 2;
      const y = beside ? r.top + r.height / 2 - h / 2 : below ? r.bottom + GAP : r.top - h - GAP;
      tip.style.left = `${Math.min(Math.max(x, EDGE), window.innerWidth - w - EDGE)}px`;
      tip.style.top = `${y}px`;
      tip.dataset.side = beside ? "right" : below ? "bottom" : "top";
      tip.dataset.shown = "true";
    };
    const hide = () => {
      window.clearTimeout(timer);
      if (tip.dataset.shown) hiddenAt = Date.now();
      delete tip.dataset.shown;
      target = null;
    };
    const aim = (el: Element | null, delay: number) => {
      if (el === target) return;
      hide();
      if (!el) return;
      target = el;
      timer = window.setTimeout(show, Date.now() - hiddenAt < WARM ? 0 : delay);
    };
    const tipOf = (e: Event) => (e.target instanceof Element ? e.target.closest("[data-tip]") : null);

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "mouse") aim(tipOf(e), DELAY);
    };
    const onFocus = (e: FocusEvent) => {
      const el = tipOf(e);
      if (el?.matches(":focus-visible")) aim(el, 0);
    };
    const onLeavePage = (e: PointerEvent) => {
      if (!e.relatedTarget) hide();
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onLeavePage);
    document.addEventListener("focusin", onFocus);
    const ends = ["focusout", "pointerdown", "keydown"] as const;
    for (const type of ends) document.addEventListener(type, hide, true);
    window.addEventListener("scroll", hide, true);
    return () => {
      hide();
      tip.remove();
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onLeavePage);
      document.removeEventListener("focusin", onFocus);
      for (const type of ends) document.removeEventListener(type, hide, true);
      window.removeEventListener("scroll", hide, true);
    };
  }, []);
  return null;
}
