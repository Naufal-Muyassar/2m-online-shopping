import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { waveTheme } from "./themeWave";

export type ThemeMode = "light" | "dark" | "system";

// The boot script in packages/config/vite-app.js reads the same key before the first paint.
const KEY = "2m.theme";
const PAGE_COLOUR = { light: "#EDF1FF", dark: "#171B30" };

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
let mode: ThemeMode = readMode();

function readMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

export const resolveTheme = (m: ThemeMode, prefersDark: boolean) => (m === "system" ? (prefersDark ? "dark" : "light") : m);

function paint() {
  const theme = resolveTheme(mode, systemDark().matches);
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", PAGE_COLOUR[theme]);
  for (const notify of listeners) notify();
}

// `from` is the pressed control: the new colours spread from it.
export function setTheme(next: ThemeMode, from?: Element | null) {
  const before = resolveTheme(mode, systemDark().matches);
  mode = next;
  try {
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    // storage blocked: the choice lasts for this visit
  }
  const after = resolveTheme(next, systemDark().matches);
  if (after === before || !from) paint();
  else void waveTheme(from, after === "dark", () => flushSync(paint));
}

if (typeof window !== "undefined") {
  systemDark().addEventListener("change", () => mode === "system" && paint());
  // Another tab changed it.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    mode = readMode();
    paint();
  });
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

export function useTheme() {
  const current = useSyncExternalStore(subscribe, () => mode);
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.classList.contains("dark"));
  return { mode: current, dark };
}
