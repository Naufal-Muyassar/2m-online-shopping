import type { PromoBackground, PromoBackgroundName, PromoFrame, PromoStyle } from "@2m/shared";

// Colours come from the preset's tokens, so the shop and the admin's preview always match.
const FILLS: Record<Exclude<PromoBackgroundName, "blur">, string> = {
  logo: "hsl(var(--rail))",
  // The paper of product photos: white, and a little softer in the dark
  white: "hsl(var(--photo))",
  blue: "hsl(var(--tone-1))",
  coral: "hsl(var(--tone-2))",
  mint: "hsl(var(--tone-3))",
  lilac: "hsl(var(--tone-4))",
  butter: "hsl(var(--tone-5))",
};

/** The CSS colour behind a photo. A blurred photo sits on the muted grey until it has loaded. */
export const fillOf = (bg: PromoBackground): string =>
  bg === "blur" ? "hsl(var(--muted))" : (FILLS[bg as keyof typeof FILLS] ?? bg);

const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** WCAG relative luminance of #rrggbb, 0 to 1. */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => channel(v / 255)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// At this luminance white and the ink (--foreground, luminance 0.022) contrast equally with the colour.
const EVEN = Math.sqrt(1.05 * (0.022 + 0.05)) - 0.05;

/** Whether text on this background should be light. */
export const isDark = (bg: PromoBackground): boolean => bg === "logo" || (bg.startsWith("#") && luminance(bg) < EVEN);

/** Light or dark text for a banner; "auto" goes light over a photo, otherwise by the background. */
export function inkOf(style: Pick<PromoStyle, "background" | "text_color">, overPhoto: boolean): "light" | "dark" {
  if (style.text_color !== "auto") return style.text_color;
  return overPhoto || isDark(style.background) ? "light" : "dark";
}

export interface Box {
  width: number;
  height: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * The focal point after dragging a photo by (dx, dy) inside its frame. The photo is drawn at `scale` times its own size
 * and its left edge sits at x% of the free space (frame minus photo), as `object-position` does; so a drag moves the
 * focal point by its share of that space. An axis with no space to move keeps its value.
 */
export function dragFocal(frame: PromoFrame, box: Box, photo: Box, dx: number, dy: number): PromoFrame {
  const ratios = [box.width / photo.width, box.height / photo.height] as const;
  const scale = (frame.fit === "cover" ? Math.max(...ratios) : Math.min(...ratios)) * frame.zoom;
  const move = (at: number, delta: number, free: number) =>
    Math.abs(free) < 1 ? at : Math.round(clamp(at + (delta / free) * 100, 0, 100) * 10) / 10;
  return {
    ...frame,
    x: move(frame.x, dx, box.width - photo.width * scale),
    y: move(frame.y, dy, box.height - photo.height * scale),
  };
}

/** 20 for "-20%", or null when there is no discount. Rounded down, so the shop never promises more than it gives. */
export function discountPercent(price: number, compareAt: number | null): number | null {
  if (compareAt === null || compareAt <= price) return null;
  return Math.floor(((compareAt - price) * 100) / compareAt) || null;
}

// Each category keeps one pastel everywhere: side list, product tile, cart row, empty photo.
const CATEGORY_TONES: Record<string, 1 | 2 | 3 | 4 | 5> = {
  beras: 5,
  bumbu: 2,
  kaleng: 4,
  mie: 3,
  minuman: 1,
  minyak: 5,
  "rumah tangga": 4,
  sayur: 3,
  snack: 2,
  telur: 5,
  tepung: 1,
};

/** The pastel for `data-tone`. A category the shop adds later gets a stable one from its name. */
export function categoryTone(category: string): 1 | 2 | 3 | 4 | 5 {
  const known = CATEGORY_TONES[category.toLowerCase()];
  if (known) return known;
  const sum = [...category].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  return ((sum % 5) + 1) as 1 | 2 | 3 | 4 | 5;
}
