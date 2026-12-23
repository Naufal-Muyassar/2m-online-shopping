import { describe, expect, it } from "vitest";
import { normalizeIdentifier, normalizePhone } from "./identity";

describe("normalizePhone", () => {
  it.each([
    ["081234567890", "081234567890"],
    [" 081234567890 ", "081234567890"],
    ["0812-3456-7890", "081234567890"],
    ["+62 812-3456-7890", "081234567890"],
    ["6281234567890", "081234567890"],
    ["+62 (0)812 3456 7890", "081234567890"],
    ["\u202a+6281234567890\u202c", "081234567890"],
    ["+6591234567", "+6591234567"],
    ["0215551234", "0215551234"],
  ])("%j becomes %s", (raw, stored) => {
    expect(normalizePhone(raw)).toBe(stored);
  });
});

describe("normalizeIdentifier", () => {
  it.each([
    [" Admin@Contoh.id ", "admin@contoh.id"],
    ["nama-depan.belakang@contoh.id", "nama-depan.belakang@contoh.id"],
    ["+62 812 3456 7890", "081234567890"],
    ["   ", ""],
  ])("%j becomes %j", (raw, stored) => {
    expect(normalizeIdentifier(raw)).toBe(stored);
  });
});
