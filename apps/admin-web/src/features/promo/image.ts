import type { PromoFrame, PromoImageType, PromoLayout, PromoStyle } from "@2m/shared";
import { BANNER_RATIO, DEFAULT_FRAME, inkOf, luminance } from "@2m/promo";

// Wide enough for a banner on a sharp screen, small enough for a phone connection.
const MAX_SIDE = 2000;
const MAX_BYTES = 600 * 1024;
/** Below this width a banner photo looks soft on a wide screen. */
export const SMALL_WIDTH = 1200;

export interface PreparedPhoto {
  blob: Blob;
  type: PromoImageType;
}

function encode(canvas: HTMLCanvasElement, type: PromoImageType, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Gagal memproses foto."))), type, quality);
  });
}

function canvasOf(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

function hasAlpha(source: CanvasImageSource, width: number, height: number): boolean {
  const scale = Math.min(1, 200 / Math.max(width, height));
  const { canvas, ctx } = canvasOf(source, width * scale, height * scale);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) return true;
  return false;
}

// JPEG, or WebP when the photo has a transparent background (PNG where the browser cannot write WebP).
async function prepare(source: CanvasImageSource, width: number, height: number): Promise<PreparedPhoto> {
  const alpha = hasAlpha(source, width, height);
  let scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  for (let attempt = 0; attempt < 8; attempt++) {
    const { canvas } = canvasOf(source, width * scale, height * scale);
    for (const quality of [0.86, 0.76, 0.66]) {
      const blob = await encode(canvas, alpha ? "image/webp" : "image/jpeg", quality);
      if (blob.size <= MAX_BYTES) return { blob, type: blob.type as PromoImageType };
      // PNG ignores the quality, so only a smaller picture helps.
      if (blob.type === "image/png") break;
    }
    scale *= 0.8;
  }
  throw new Error("Foto terlalu besar untuk dikecilkan.");
}

export async function prepareFile(file: File): Promise<PreparedPhoto> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Format foto tidak didukung. Pakai JPG, PNG atau WebP.");
  }
  try {
    return await prepare(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Foto tidak bisa dibuka. Unggah ulang fotonya."));
    img.src = src;
  });
}

// Paper white: bright in every channel and without a tint.
const isPaper = (r: number, g: number, b: number) => Math.min(r, g, b) >= 232 && Math.max(r, g, b) - Math.min(r, g, b) <= 16;

/**
 * Clears the white that touches the photo's edge, so white parts inside the product stay, and trims the empty space
 * around what is left. Null when there is no white to clear.
 */
export async function removeWhite(src: string): Promise<PreparedPhoto | null> {
  const img = await loadImage(src);
  const { canvas, ctx } = canvasOf(img, img.naturalWidth, img.naturalHeight);
  const { width: w, height: h } = canvas;
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const cleared = new Uint8Array(w * h);
  const stack: number[] = [];
  const visit = (i: number) => {
    if (cleared[i] || (px[i * 4 + 3]! > 0 && !isPaper(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!))) return;
    cleared[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < w; x++) {
    visit(x);
    visit((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  let count = 0;
  while (stack.length > 0) {
    const i = stack.pop()!;
    count++;
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
  if (count < w * h * 0.03) return null;
  let [left, top, right, bottom] = [w, h, 0, 0];
  for (let i = 0; i < cleared.length; i++) {
    const at = i * 4;
    if (cleared[i]) {
      px[at + 3] = 0;
      continue;
    }
    left = Math.min(left, i % w);
    right = Math.max(right, i % w);
    top = Math.min(top, Math.floor(i / w));
    bottom = Math.floor(i / w);
    // The product's rim is mixed with the paper: take the white back out and let the rim fade instead.
    const x = i % w;
    const rim = (x > 0 && cleared[i - 1]) || (x < w - 1 && cleared[i + 1]) || (i >= w && cleared[i - w]) || (i < w * (h - 1) && cleared[i + w]);
    if (!rim) continue;
    const share = Math.min(1, Math.max(0.15, (255 - Math.min(px[at]!, px[at + 1]!, px[at + 2]!)) / 90));
    for (let c = 0; c < 3; c++) px[at + c] = Math.max(0, (px[at + c]! - 255 * (1 - share)) / share);
    px[at + 3] = Math.round(px[at + 3]! * share);
  }
  if (right <= left || bottom <= top) return null;
  ctx.putImageData(image, 0, 0);
  const cut = document.createElement("canvas");
  cut.width = right - left + 1;
  cut.height = bottom - top + 1;
  cut.getContext("2d")!.drawImage(canvas, -left, -top);
  return prepare(cut, cut.width, cut.height);
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

export interface PhotoFacts {
  width: number;
  height: number;
  // A product on white paper
  paper: boolean;
  // Its background is transparent
  clear: boolean;
  // Up to three main colours, for the background picker
  colors: string[];
}

export function readFacts(img: HTMLImageElement): PhotoFacts {
  const side = 48;
  const { ctx } = canvasOf(img, side, side);
  const { data } = ctx.getImageData(0, 0, side, side);
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let edge = 0;
  let paper = 0;
  let clear = 0;
  for (let i = 0; i < side * side; i++) {
    const [r, g, b, alpha] = [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!, data[i * 4 + 3]!];
    const x = i % side;
    const y = Math.floor(i / side);
    if (x === 0 || y === 0 || x === side - 1 || y === side - 1) {
      edge++;
      if (alpha < 40) clear++;
      else if (isPaper(r, g, b)) paper++;
    }
    if (alpha < 200) continue;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    buckets.set(key, { n: bucket.n + 1, r: bucket.r + r, g: bucket.g + g, b: bucket.b + b });
  }
  const picked: { r: number; g: number; b: number }[] = [];
  for (const { n, ...sum } of [...buckets.values()].sort((a, b) => b.n - a.n)) {
    const c = { r: sum.r / n, g: sum.g / n, b: sum.b / n };
    if (n < side || isPaper(c.r, c.g, c.b)) continue;
    if (picked.every((p) => Math.abs(p.r - c.r) + Math.abs(p.g - c.g) + Math.abs(p.b - c.b) > 90)) picked.push(c);
    if (picked.length === 3) break;
  }
  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    paper: paper / edge > 0.9,
    // A trimmed product still touches the edge in places.
    clear: clear / edge > 0.25,
    colors: picked.map((c) => hex(c.r, c.g, c.b)),
  };
}

/** Where a new photo starts for each style: filled where cropping is safe, whole where it is not. */
export function startFrames(layout: PromoLayout, facts: PhotoFacts): { desktop: PromoFrame; phone: PromoFrame } {
  const whole: PromoFrame = { ...DEFAULT_FRAME, fit: "contain" };
  const ratio = facts.width / facts.height;
  const pick = (frameRatio: number): PromoFrame => {
    if (layout === "photo") return DEFAULT_FRAME;
    // On white paper it fills its rounded card; cut out, it stands free on the colour.
    if (layout === "split") return facts.clear ? { ...whole, zoom: 0.9 } : DEFAULT_FRAME;
    // A finished poster may lose a sliver at the edge, never its text.
    return Math.abs(ratio / frameRatio - 1) <= 0.06 ? DEFAULT_FRAME : whole;
  };
  return { desktop: pick(BANNER_RATIO.desktop), phone: pick(BANNER_RATIO.phone) };
}

// Text on a photo has to reach 4.5:1 (WCAG AA) against nearly the brightest (or darkest) spot behind it.
const CONTRAST = 4.5;
const SHADES = { light: "#0d1026", dark: "#ffffff" } as const;
const INK = { light: 1, dark: 0.022 } as const;

/** The least shade that keeps the text readable on this photo, in percent and in steps of 5. */
export function shadeNeeded(img: HTMLImageElement, style: PromoStyle, device: "desktop" | "phone"): number {
  const h = 36;
  const w = Math.round(h * BANNER_RATIO[device]);
  const frame = style[device];
  const ratios = [w / img.naturalWidth, h / img.naturalHeight] as const;
  const scale = (frame.fit === "cover" ? Math.max(...ratios) : Math.min(...ratios)) * frame.zoom;
  const [pw, ph] = [img.naturalWidth * scale, img.naturalHeight * scale];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#888";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, (frame.x / 100) * (w - pw), (frame.y / 100) * (h - ph), pw, ph);
  const from = style.text_x === "right" ? 0.4 : style.text_x === "center" ? 0.14 : 0.04;
  const to = style.text_x === "right" ? 0.96 : style.text_x === "center" ? 0.86 : 0.6;
  const top = style.text_y === "bottom" ? 0.3 : 0.05;
  const bottom = style.text_y === "top" ? 0.7 : 0.95;
  const { data } = ctx.getImageData(
    Math.round(from * w),
    Math.round(top * h),
    Math.max(1, Math.round((to - from) * w)),
    Math.max(1, Math.round((bottom - top) * h)),
  );
  const pixels: [number, number, number][] = [];
  for (let i = 0; i < data.length; i += 4) pixels.push([data[i]!, data[i + 1]!, data[i + 2]!]);
  const ink = inkOf(style, true);
  pixels.sort((a, b) => luminance(hex(...a)) - luminance(hex(...b)));
  const worst = pixels[Math.floor(pixels.length * (ink === "light" ? 0.96 : 0.04))]!;
  const shade = [1, 3, 5].map((i) => parseInt(SHADES[ink].slice(i, i + 2), 16)) as [number, number, number];
  for (let pct = 0; pct < 90; pct += 5) {
    // The shade is a little lighter where the text ends (see .promo-banner-shade).
    const alpha = (pct / 100) * 0.94;
    const mixed = luminance(hex(...(worst.map((v, i) => v * (1 - alpha) + shade[i]! * alpha) as [number, number, number])));
    const [hi, lo] = mixed > INK[ink] ? [mixed, INK[ink]] : [INK[ink], mixed];
    if ((hi + 0.05) / (lo + 0.05) >= CONTRAST) return pct;
  }
  return 90;
}
