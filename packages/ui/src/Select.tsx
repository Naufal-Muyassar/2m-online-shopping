import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";
import { IconCheck, IconChevronDown } from "./icons";
import { Layer } from "./Layer";
import { useHighlight, usePopover } from "./popover";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  // Small right-aligned text, for example a count
  hint?: string;
  disabled?: boolean;
}

// Letters typed within this time belong to one name.
const TYPING_MS = 700;

interface Props<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  // Accessible name of the control
  label: string;
  // Shown while `value` is not one of the options, for a choice that has no default
  placeholder?: string;
  icon?: ReactNode;
  // Marks the trigger when a filter is narrowing the list
  active?: boolean;
  align?: "start" | "end";
  disabled?: boolean;
  className?: string;
}

// The only dropdown in the apps: replaces the native <select>, so it follows the design system and animates.
// Keyboard: Enter, Space or the arrows open it; arrows, Home, End or typing a name move; Enter picks; Escape closes.
export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  placeholder,
  icon,
  active,
  align = "start",
  disabled,
  className,
}: Props<T>) {
  const id = useId();
  const { triggerRef, menuRef, open, setOpen, close, style } = usePopover<HTMLButtonElement>({ align, minWidth: 260 });
  const found = options.findIndex((o) => o.value === value);
  const selectedIndex = Math.max(0, found);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const highlight = useHighlight(menuRef, activeIndex, open);
  const selected = found < 0 && placeholder !== undefined ? undefined : options[selectedIndex];
  const typed = useRef({ text: "", at: 0 });

  // A long list keeps the keyboard's option in view.
  useEffect(() => {
    if (open) menuRef.current?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, menuRef]);

  const openMenu = () => {
    if (disabled) return;
    setActiveIndex(selectedIndex);
    setOpen(true);
    // Focus moves into the list once it exists, so the keys below drive it.
    requestAnimationFrame(() => menuRef.current?.focus());
  };

  const pick = (i: number) => {
    const option = options[i];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    close();
  };

  const move = (from: number, step: number) => {
    for (let i = 1; i <= options.length; i++) {
      const next = (from + step * i + options.length * 4) % options.length;
      if (!options[next]?.disabled) return next;
    }
    return from;
  };

  // Typing jumps to the next option that starts with it, as a native list does.
  const search = (key: string) => {
    const now = Date.now();
    const text = (now - typed.current.at < TYPING_MS ? typed.current.text : "") + key.toLowerCase();
    typed.current = { text, at: now };
    const from = text.length === 1 ? activeIndex + 1 : activeIndex;
    for (let i = 0; i < options.length; i++) {
      const at = (from + i) % options.length;
      const option = options[at]!;
      if (!option.disabled && option.label.toLowerCase().startsWith(text)) return setActiveIndex(at);
    }
  };

  const onTriggerKey = (e: KeyboardEvent) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      openMenu();
    }
  };

  const onMenuKey = (e: KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => setActiveIndex((i) => move(i, 1)),
      ArrowUp: () => setActiveIndex((i) => move(i, -1)),
      Home: () => setActiveIndex(move(-1, 1)),
      End: () => setActiveIndex(move(options.length, -1)),
      Enter: () => pick(activeIndex),
      " ": () => pick(activeIndex),
      Escape: () => close(),
      Tab: () => close(false),
    };
    // In the middle of a name a space is a letter, not a pick.
    const typing = typed.current.text !== "" && Date.now() - typed.current.at < TYPING_MS;
    const run = e.key === " " && typing ? undefined : keys[e.key];
    if (!run) {
      if (e.key === " ") e.preventDefault();
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) search(e.key);
      return;
    }
    // Escape closes the menu only, not the dialog it was opened from.
    e.stopPropagation();
    if (e.key !== "Tab") e.preventDefault();
    run();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={cn("select-trigger", className)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        aria-label={`${label}: ${selected?.label ?? placeholder ?? ""}`}
        data-active={active || undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onTriggerKey}
      >
        {icon && <span className="select-icon">{icon}</span>}
        <span className="select-value" data-empty={selected ? undefined : true}>
          {selected?.label ?? placeholder}
        </span>
        <IconChevronDown className="select-chevron" />
      </button>
      {open && (
        <Layer
          ref={menuRef}
          id={`${id}-menu`}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={`${id}-opt-${activeIndex}`}
          className="select-menu"
          style={style}
          onKeyDown={onMenuKey}
        >
          <span aria-hidden="true" className="select-highlight" data-ready={highlight.ready} style={highlight.style} />
          {options.map((o, i) => (
            <div
              key={o.value}
              id={`${id}-opt-${i}`}
              data-index={i}
              role="option"
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              className="select-option"
              onPointerEnter={() => !o.disabled && setActiveIndex(i)}
              onClick={() => pick(i)}
            >
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.hint && <span className="select-option-hint">{o.hint}</span>}
              <IconCheck className="select-option-check" />
            </div>
          ))}
        </Layer>
      )}
    </>
  );
}
