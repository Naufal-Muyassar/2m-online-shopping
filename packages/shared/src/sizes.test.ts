import { describe, expect, it } from "vitest";
import { formatSize, parseSize, sameSize, splitSize } from "./sizes";

describe("parseSize", () => {
  it.each([
    ["½ kg", 500, "g"],
    ["1/2 kg", 500, "g"],
    ["0,5 kg", 500, "g"],
    ["setengah kilo", 500, "g"],
    ["500 gr", 500, "g"],
    ["500 gram", 500, "g"],
    ["seperempat kilo", 250, "g"],
    ["1/4 kg", 250, "g"],
    ["250g", 250, "g"],
    ["sekilo", 1000, "g"],
    ["1 kilo", 1000, "g"],
    ["2 L", 2000, "ml"],
    ["2 liter", 2000, "ml"],
    ["2000 ml", 2000, "ml"],
    ["10 butir", 10, "pcs"],
    ["isi 10", 10, "pcs"],
    ["Premium 5 kg", 5000, "g"],
  ])("reads %s", (text, amount, unit) => {
    expect(parseSize(text)).toEqual({ amount, unit });
  });

  it.each(["1 tray", "minyak goreng", "5 lusin", "0 kg", "1/0 kg"])("finds no size in %s", (text) => {
    expect(parseSize(text)).toBeNull();
  });

  it("returns the rest of the question", () => {
    expect(splitSize("gula bisa beli setengah kilo?").rest.replace(/\s+/g, " ")).toBe("gula bisa beli ?");
  });

  it("compares within 2% and only the same unit", () => {
    expect(sameSize({ amount: 500, unit: "g" }, { amount: 505, unit: "g" })).toBe(true);
    expect(sameSize(parseSize("1/3 kg")!, { amount: 300, unit: "g" })).toBe(false);
    expect(sameSize({ amount: 500, unit: "g" }, { amount: 500, unit: "ml" })).toBe(false);
  });

  it("writes sizes the way a shelf label does", () => {
    expect([500, 250, 750, 1500].map((amount) => formatSize({ amount, unit: "g" }))).toEqual([
      "½ kg",
      "¼ kg",
      "750 g",
      "1,5 kg",
    ]);
    expect(formatSize({ amount: 2000, unit: "ml" })).toBe("2 L");
    expect(formatSize({ amount: 10, unit: "pcs" })).toBe("10 butir");
  });
});
