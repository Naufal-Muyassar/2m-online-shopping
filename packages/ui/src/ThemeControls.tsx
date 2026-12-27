import { useRef } from "react";
import { cn } from "./cn";
import { IconDevice, IconMoon, IconSun } from "./icons";
import { Segmented } from "./Segmented";
import { setTheme, useTheme, type ThemeMode } from "./theme";

// One press switches between light and dark. For a header; the full choice is `ThemePicker`.
export function ThemeButton({ className }: { className?: string }) {
  const { dark } = useTheme();
  const label = dark ? "Mode terang" : "Mode gelap";
  return (
    <button type="button" className={cn("icon-btn theme-btn", className)} aria-label={label} data-tip={label} onClick={(e) => setTheme(dark ? "light" : "dark", e.currentTarget)}>
      <span key={String(dark)} className="theme-btn-icon">
        {dark ? <IconSun /> : <IconMoon />}
      </span>
    </button>
  );
}

const option = (Icon: typeof IconSun, text: string) => (
  <span className="theme-option">
    <Icon />
    {text}
  </span>
);

export function ThemePicker({ className }: { className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const { mode } = useTheme();
  return (
    <div ref={root} className={className}>
      <Segmented<ThemeMode>
        label="Tampilan"
        value={mode}
        onChange={(next) => setTheme(next, root.current?.querySelector(`[data-id="${next}"]`))}
        items={[
          { id: "light", label: option(IconSun, "Terang") },
          { id: "dark", label: option(IconMoon, "Gelap") },
          { id: "system", label: option(IconDevice, "Otomatis") },
        ]}
      />
    </div>
  );
}
