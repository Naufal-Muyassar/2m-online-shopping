import { describe, expect, it } from "vitest";
import type { AssistantIntent } from "@2m/shared";
import { maskPii } from "./mask";
import { decide, extractOrderCodes, GATES, type HandlerName } from "./router";

const scored = (intent: AssistantIntent, confidence: number, second = 0) => ({
  intent,
  confidence,
  alternatives: second ? [{ intent: "info_umum" as const, confidence: second }] : [],
  model_version: "x",
});

describe("decide", () => {
  it.each(Object.keys(GATES) as HandlerName[])("passes %s at its threshold and not just below", (name) => {
    const at = GATES[name].confidence;
    expect(decide(scored(name, at), "app", "halo").handler).toBe(name);
    expect(decide(scored(name, at - 0.01), "app", "halo")).toMatchObject({ handler: null, belowThreshold: true });
  });

  it("needs a margin for complaints", () => {
    expect(decide(scored("komplain", 0.45, 0.4), "app", "x")).toMatchObject({ handler: null, belowThreshold: true });
    expect(decide(scored("komplain", 0.45, 0.3), "app", "x").handler).toBe("komplain");
  });

  it.each(["info_umum", "di_luar_konteks"] as const)("leaves %s to chat", (name) => {
    expect(decide(scored(name, 0.99), "app", "halo")).toMatchObject({ handler: null, belowThreshold: false });
  });

  it("offers no product or shipping handler on Telegram", () => {
    expect(decide(scored("tanya_produk", 0.9), "telegram", "x").handler).toBeNull();
    expect(decide(scored("tanya_ongkir", 0.9), "telegram", "x").handler).toBeNull();
    expect(decide(scored("cek_pesanan", 0.9), "telegram", "x").handler).toBe("cek_pesanan");
  });

  it("treats a message that is only an order code as an order question, in the app only", () => {
    const low = scored("komplain", 0.38, 0.35);
    expect(decide(low, "app", " [kode_pesanan], [kode_pesanan]? ")).toMatchObject({
      handler: "cek_pesanan",
      confidence: 1,
    });
    expect(decide(low, "app", "[kode_pesanan] rusak").handler).toBeNull();
    expect(decide(low, "app", "??").handler).toBeNull();
    expect(decide(low, "telegram", "[kode_pesanan]").handler).toBeNull();
  });
});

describe("extractOrderCodes", () => {
  it.each([
    "ORD–261205–AB12",
    "ORD—261205—AB12",
    "ORD−261205−AB12",
    "ORD - 261205 - AB12",
    "ord_261205_ab12",
    "ORD.261205.AB12",
    "ORD/261205/AB12",
  ])("reads and hides %s", (written) => {
    expect(extractOrderCodes(`pesanan ${written} mana?`)).toEqual(["ORD-261205-AB12"]);
    expect(maskPii(`pesanan ${written} mana?`)).toBe("pesanan [kode_pesanan] mana?");
  });

  it("normalises, removes repeats and keeps three", () => {
    expect(extractOrderCodes("ord 241205 ab12 dan ORD-241205-AB12, ORD241205CD34")).toEqual([
      "ORD-241205-AB12",
      "ORD-241205-CD34",
    ]);
    expect(extractOrderCodes("tanpa kode")).toEqual([]);
    expect(extractOrderCodes([1, 2, 3, 4].map((n) => `ORD-241205-AAA${n}`).join(" "))).toHaveLength(3);
  });
});

describe("size and ecer wording", () => {
  it.each(["gula bisa beli setengah kilo?", "telur bisa dibeli eceran?", "minyak ada ukuran apa saja?"])(
    "lets %s through from 0.25",
    (text) => {
      expect(decide(scored("tanya_produk", 0.25), "app", text).handler).toBe("tanya_produk");
      expect(decide(scored("tanya_produk", 0.24), "app", text).handler).toBeNull();
    },
  );

  it("changes nothing for other wording, intents or channels", () => {
    expect(decide(scored("tanya_produk", 0.29), "app", "ada gula 1 kg?").handler).toBeNull();
    expect(decide(scored("tanya_ongkir", 0.29), "app", "ongkir setengah kilo?").handler).toBeNull();
    expect(decide(scored("tanya_produk", 0.29), "telegram", "telur bisa ecer?").handler).toBeNull();
  });
});

describe("maskPii and invisible characters", () => {
  it("masks a phone number and an order code split by zero-width characters", () => {
    expect(maskPii("hubungi 0812\u200b3456\u200b7890")).toBe("hubungi [nomor]");
    expect(maskPii("pesanan ORD-261210-A\u200bB12 mana?")).toBe("pesanan [kode_pesanan] mana?");
  });
});
