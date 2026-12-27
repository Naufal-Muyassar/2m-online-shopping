import { useId, useState, type InputHTMLAttributes, type KeyboardEvent } from "react";
import { cn } from "./cn";
import { Layer } from "./Layer";
import { useHighlight, usePopover } from "./popover";

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "list"> {
  value: string;
  onChange: (value: string) => void;
  suggestions: readonly string[];
}

// A text field that offers known values while still taking a new one: replaces the native <datalist>.
// Keyboard: the arrows open the list and move in it, Enter picks the marked row, Escape closes it.
export function SuggestField({ value, onChange, suggestions, className, disabled, ...input }: Props) {
  const id = useId();
  const { triggerRef, menuRef, open, setOpen, style } = usePopover<HTMLInputElement>({ maxHeight: 264 });
  const [activeIndex, setActiveIndex] = useState(-1);
  const text = value.trim().toLowerCase();
  // A value that already is one of them shows the whole list again, so another one is a click away.
  const exact = suggestions.some((s) => s.toLowerCase() === text);
  const matches = exact ? suggestions : suggestions.filter((s) => s.toLowerCase().includes(text));
  const shown = open && !disabled && matches.length > 0;
  const highlight = useHighlight(menuRef, activeIndex, shown);

  const show = () => {
    setActiveIndex(-1);
    setOpen(true);
  };
  const pick = (s: string) => {
    onChange(s);
    setOpen(false);
  };
  const move = (step: number) => {
    if (!shown) return show();
    const next = activeIndex < 0 ? (step > 0 ? 0 : matches.length - 1) : (activeIndex + step + matches.length) % matches.length;
    setActiveIndex(next);
    menuRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && shown && matches[activeIndex]) {
      e.preventDefault();
      pick(matches[activeIndex]);
    } else if (e.key === "Escape" && shown) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <>
      <input
        {...input}
        ref={triggerRef}
        className={cn("field", className)}
        value={value}
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={shown ? `${id}-menu` : undefined}
        aria-activedescendant={shown && activeIndex >= 0 ? `${id}-opt-${activeIndex}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          show();
        }}
        onClick={show}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {shown && (
        <Layer
          ref={menuRef}
          id={`${id}-menu`}
          role="listbox"
          aria-label="Saran"
          className="select-menu"
          style={style}
          // Keeps the focus in the field, so its blur does not close the list before the click lands.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
        >
          <span aria-hidden="true" className="select-highlight" data-ready={highlight.ready} style={highlight.style} />
          {matches.map((s, i) => (
            <div
              key={s}
              id={`${id}-opt-${i}`}
              data-index={i}
              role="option"
              aria-selected={i === activeIndex}
              className="select-option"
              onPointerEnter={() => setActiveIndex(i)}
              onClick={() => pick(s)}
            >
              <span className="min-w-0 flex-1 truncate">{s}</span>
            </div>
          ))}
        </Layer>
      )}
    </>
  );
}
