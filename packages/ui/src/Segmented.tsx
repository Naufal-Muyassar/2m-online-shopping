import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";
import { useThumb } from "./motion";

export interface SegmentedItem<T extends string> {
  id: T;
  label: ReactNode;
  // Accessible and hover name when the visible label is shortened.
  title?: string;
}

interface Props<T extends string> {
  items: SegmentedItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}

export function Segmented<T extends string>({ items, value, onChange, label, className }: Props<T>) {
  const root = useRef<HTMLDivElement>(null);
  const { style, ready } = useThumb(root, "[aria-selected='true']", `${value}:${items.length}`);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const at = items.findIndex((i) => i.id === value);
    const next = items[(at + (e.key === "ArrowRight" ? 1 : items.length - 1)) % items.length]!;
    onChange(next.id);
    root.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus();
  };

  return (
    <div ref={root} className={cn("segmented", className)} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      <span aria-hidden="true" className="segmented-thumb" data-ready={ready} style={style} />
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          data-id={item.id}
          aria-selected={item.id === value}
          aria-label={item.title}
          data-tip={item.title}
          tabIndex={item.id === value ? 0 : -1}
          onClick={() => onChange(item.id)}
          className="segmented-item"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
