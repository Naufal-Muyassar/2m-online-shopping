// Indonesian numbers are stored as 08…, so "+62 812-3456-7890" and "62812…" name the same account.
// Foreign numbers keep their +country prefix.
export function normalizePhone(raw: string): string {
  return raw.replace(/[\s\p{Cf}().-]/gu, "").replace(/^\+?620?(?=8)/, "0");
}

/** What a user types to sign in: an email or a phone number, in the form it is stored in. */
export function normalizeIdentifier(raw: string): string {
  return raw.includes("@") ? raw.trim().toLowerCase() : normalizePhone(raw);
}
