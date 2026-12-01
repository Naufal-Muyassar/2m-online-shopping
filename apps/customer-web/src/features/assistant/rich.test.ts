import { describe, expect, it } from "vitest";
import { parseInline, parseRich } from "./rich";

describe("parseInline", () => {
  it("splits bold runs", () => {
    expect(parseInline("Ongkir **Rp5.000** per km")).toEqual([
      { text: "Ongkir ", bold: false },
      { text: "Rp5.000", bold: true },
      { text: " per km", bold: false },
    ]);
  });

  it("leaves an unclosed marker as text", () => {
    expect(parseInline("a **b")).toEqual([{ text: "a **b", bold: false }]);
  });
});

describe("parseRich", () => {
  it("keeps plain text as one paragraph", () => {
    expect(parseRich("Toko buka jam 07.00.")).toEqual([{ kind: "p", parts: [{ text: "Toko buka jam 07.00.", bold: false }] }]);
  });

  it("splits paragraphs on blank lines", () => {
    expect(parseRich("Satu.\n\nDua.").map((b) => b.kind)).toEqual(["p", "p"]);
  });

  it("groups bullets and numbers into lists", () => {
    const blocks = parseRich("Cara bayar:\n- Transfer\n* QRIS\n\n2. Pilih\n3) Bayar");
    expect(blocks.map((b) => b.kind)).toEqual(["p", "ul", "ol"]);
    expect(blocks[1]).toMatchObject({ items: [[{ text: "Transfer" }], [{ text: "QRIS" }]] });
    expect(blocks[2]).toMatchObject({ start: 2, items: [[{ text: "Pilih" }], [{ text: "Bayar" }]] });
  });

  it("never turns HTML into markup", () => {
    expect(parseRich("<b>x</b>")).toEqual([{ kind: "p", parts: [{ text: "<b>x</b>", bold: false }] }]);
  });
});
