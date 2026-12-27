import { describe, expect, it } from "vitest";
import type { PromoFrame } from "@2m/shared";
import { discountPercent, dragFocal, inkOf, isDark, luminance } from "./look";

const frame = (over: Partial<PromoFrame> = {}): PromoFrame => ({ fit: "cover", x: 50, y: 50, zoom: 1, ...over });

// Where the photo's left edge is drawn: object-position plus a scale around the same point.
function leftEdge(f: PromoFrame, box: number, photo: number, fitScale: number) {
  return (f.x / 100) * (box - photo * fitScale * f.zoom);
}

describe("dragFocal", () => {
  it("keeps the photo under the finger", () => {
    const box = { width: 400, height: 200 };
    const photo = { width: 1000, height: 1000 };
    for (const start of [frame({ zoom: 1.5 }), frame({ zoom: 3, x: 30 }), frame({ fit: "contain", x: 40 })]) {
      const fit = start.fit === "cover" ? 0.4 : 0.2;
      const end = dragFocal(start, box, photo, 24, 0);
      expect(leftEdge(end, 400, 1000, fit) - leftEdge(start, 400, 1000, fit)).toBeCloseTo(24, 0);
      expect(end.y).toBe(start.y);
    }
  });

  it("stops at the photo's edge and leaves an axis without room alone", () => {
    const wide = { width: 2000, height: 1000 };
    expect(dragFocal(frame(), { width: 400, height: 400 }, wide, 5000, 90)).toMatchObject({ x: 0, y: 50 });
    expect(dragFocal(frame(), { width: 400, height: 400 }, wide, -5000, 0)).toMatchObject({ x: 100, y: 50 });
  });
});

describe("text colour", () => {
  it("follows the background unless the admin picks one", () => {
    expect([isDark("logo"), isDark("butter"), isDark("#101820"), isDark("#ffe08a")]).toEqual([true, false, true, false]);
    expect(inkOf({ background: "butter", text_color: "auto" }, false)).toBe("dark");
    expect(inkOf({ background: "butter", text_color: "auto" }, true)).toBe("light");
    expect(inkOf({ background: "logo", text_color: "dark" }, false)).toBe("dark");
  });

  it("always picks the text colour that contrasts more", () => {
    const ink = luminance("#232846");
    for (const hex of ["#e50000", "#3863e1", "#7a7a7a", "#8a8a8a", "#22aa66", "#ff8800", "#c0392b"]) {
      const bg = luminance(hex);
      const light = 1.05 / (bg + 0.05);
      const dark = (Math.max(bg, ink) + 0.05) / (Math.min(bg, ink) + 0.05);
      expect([hex, isDark(hex)]).toEqual([hex, light > dark]);
    }
  });
});

describe("discountPercent", () => {
  it("rounds down and hides anything that is not a discount", () => {
    expect([discountPercent(9_600, 12_000), discountPercent(9_999, 15_000), discountPercent(12_000, 12_000)]).toEqual([20, 33, null]);
    expect([discountPercent(12_000, null), discountPercent(11_999, 12_000)]).toEqual([null, null]);
  });
});
