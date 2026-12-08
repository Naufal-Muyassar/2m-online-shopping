import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";
import { ASSISTANT_MESSAGE_MAX } from "@2m/shared";
import { assistantFailure, assistantFailureMessage, isComplaint, isNoAnswer, needsAdminNotice, tooLongMessage } from "./errors";

function apiError(status: number, code: string, details?: Record<string, unknown>) {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, null, {
    status,
    statusText: "",
    headers: {},
    config,
    data: { error: { code, message: "English server text", details } },
  });
}

describe("assistant failures", () => {
  it("treats unavailable, timeout and a dropped connection as the service being down", () => {
    expect(assistantFailure(apiError(503, "AI_UNAVAILABLE"))).toBe("down");
    expect(assistantFailure(apiError(504, "AI_TIMEOUT"))).toBe("down");
    expect(assistantFailure(new AxiosError("Network Error", "ERR_NETWORK"))).toBe("down");
  });

  it("separates quota, too long and other errors", () => {
    expect(assistantFailure(apiError(429, "AI_BUDGET_EXCEEDED", { scope: "user" }))).toBe("quota");
    expect(assistantFailure(apiError(413, "AI_INPUT_TOO_LONG", { max: 500 }))).toBe("too_long");
    expect(assistantFailure(apiError(400, "VALIDATION_ERROR"))).toBe("other");
  });

  it("gives each failure its own Indonesian message", () => {
    const messages = [
      assistantFailureMessage(apiError(503, "AI_UNAVAILABLE")),
      assistantFailureMessage(apiError(504, "AI_TIMEOUT")),
      assistantFailureMessage(apiError(429, "AI_BUDGET_EXCEEDED", { scope: "user" })),
      assistantFailureMessage(apiError(429, "AI_BUDGET_EXCEEDED", { scope: "global" })),
      assistantFailureMessage(apiError(413, "AI_INPUT_TOO_LONG", { max: 500 })),
    ];
    expect(new Set(messages).size).toBe(messages.length);
    expect(messages.join(" ")).not.toContain("English server text");
    expect(messages[2]).toContain("Kuota pertanyaan Anda");
    expect(messages[4]).toContain("500 karakter");
    expect(assistantFailureMessage(new AxiosError("Network Error", "ERR_NETWORK"))).toBe(messages[0]);
  });

  it("reads a refusal without sources as no answer, but not a greeting", () => {
    expect(isNoAnswer({ intent: "di_luar_konteks", sources: [] })).toBe(true);
    expect(isNoAnswer({ intent: "info_umum", sources: [] })).toBe(false);
    expect(isNoAnswer({ intent: "tanya_ongkir", sources: [{ id: "ongkir", title: "Ongkos kirim" }] })).toBe(false);
  });

  it("offers the admin chat for a complaint, answered or not", () => {
    expect(isComplaint({ intent: "komplain" })).toBe(true);
    expect(isComplaint({ intent: "cek_pesanan" })).toBe(false);
  });

  it("does not offer the admin twice when the card already does", () => {
    const complaint = { intent: "komplain" as const, sources: [] };
    expect(needsAdminNotice(complaint)).toBe(true);
    expect(needsAdminNotice({ ...complaint, card: { type: "handoff", branch_id: null, order_id: null } })).toBe(false);
  });

  it("stops an over-long question before it is sent", () => {
    expect(tooLongMessage("a".repeat(ASSISTANT_MESSAGE_MAX))).toBeNull();
    expect(tooLongMessage("a".repeat(ASSISTANT_MESSAGE_MAX + 1))).toContain(`${ASSISTANT_MESSAGE_MAX} karakter`);
  });
});
