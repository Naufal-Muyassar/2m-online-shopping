import { describe, expect, it } from "vitest";
import preset from "@2m/config/tailwind-preset";
import { resolveTheme } from "./theme";

type Styles = Record<string, unknown>;

// Reads the tokens the way the page gets them: from what the preset's plugin adds to :root and .dark.
function readTokens() {
  const base: Record<string, Styles> = {};
  const plugin = preset.plugins[0] as (api: { addBase: (s: Record<string, Styles>) => void; addComponents: () => void }) => void;
  plugin({ addBase: (s) => Object.assign(base, s), addComponents: () => {} });
  const light = base[":root"] as Record<string, string>;
  return { light, dark: { ...light, ...(base[".dark"] as Record<string, string>) } };
}

function luminance(hsl: string) {
  const [h, s, l] = hsl.split(" ").map((x) => parseFloat(x)) as [number, number, number];
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ["background", "surface", "muted", "tone-1", "tone-2", "tone-3", "tone-4", "tone-5"];
const PAIRS: [text: string, on: string][] = [
  ...SURFACES.flatMap((on): [string, string][] => [["foreground", on], ["muted-foreground", on]]),
  ["foreground", "primary-surface"],
  ["foreground", "layer"],
  ["muted-foreground", "layer"],
  ["primary-foreground", "primary"],
  ["primary-foreground", "primary-pressed"],
  ["primary-foreground", "promo"],
  ["primary-pressed", "primary-surface"],
  ["primary-pressed", "surface"],
  ["primary-pressed", "background"],
  ["destructive-foreground", "destructive"],
  ["destructive", "destructive-surface"],
  ["destructive", "surface"],
  ["success", "success-surface"],
  ["success", "surface"],
  ["warning", "warning-surface"],
  ["info", "info-surface"],
  ["rail-foreground", "rail"],
  ["rail-muted", "rail"],
  ...[1, 2, 3, 4, 5].map((n): [string, string] => [`tone-${n}-ink`, `tone-${n}`]),
];

describe("theme", () => {
  it("follows the device only when nothing was chosen", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  const tokens = readTokens();
  for (const mode of ["light", "dark"] as const) {
    it.each(PAIRS)(`${mode}: %s on %s reads at 4.5:1`, (text, on) => {
      expect(contrast(tokens[mode][`--${text}`]!, tokens[mode][`--${on}`]!)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
