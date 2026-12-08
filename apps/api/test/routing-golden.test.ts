// Every golden message must reach the right handler when ml-api names its intent correctly.
// How often the real model does that is measured separately by `pnpm --filter api eval:routing`.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AssistantIntent } from "@2m/shared";
import { mlIntent } from "../src/modules/ai-gateway/client";
import { maskPii } from "../src/modules/ai-gateway/mask";
import {
  extractOrderCodes,
  handlers,
  INTENT_MODEL_VERSION,
  route,
  type Channel,
  type HandlerName,
} from "../src/modules/ai-gateway/router";

vi.mock("../src/modules/ai-gateway/client", () => ({ mlIntent: vi.fn() }));
vi.mock("../src/modules/ai-gateway/complaint-handoff", () => ({
  complaintHandoff: vi.fn(),
  handoffCard: vi.fn(async () => ({ type: "handoff", branch_id: null, order_id: null })),
}));

interface Golden {
  id: string;
  text: string;
  intent: AssistantIntent;
}

const golden: Golden[] = readFileSync(
  new URL("../../../services/ml-api/eval/golden_set/routing.jsonl", import.meta.url),
  "utf8",
)
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));

const EXPECTED: Record<Channel, Partial<Record<AssistantIntent, HandlerName>>> = {
  app: {
    cek_pesanan: "cek_pesanan",
    tanya_produk: "tanya_produk",
    tanya_ongkir: "tanya_ongkir",
    komplain: "komplain",
  },
  telegram: { cek_pesanan: "cek_pesanan", komplain: "komplain" },
};

const original = { ...handlers };
beforeAll(() => {
  for (const name of Object.keys(original) as HandlerName[]) handlers[name] = async () => ({ answer: name });
});
afterAll(() => {
  Object.assign(handlers, original);
});

describe("routing golden set", () => {
  it("has at least ten messages per intent", () => {
    const counts = new Map<string, number>();
    for (const g of golden) counts.set(g.intent, (counts.get(g.intent) ?? 0) + 1);
    expect(counts.size).toBe(6);
    expect(Math.min(...counts.values())).toBeGreaterThanOrEqual(10);
    expect(new Set(golden.map((g) => g.id)).size).toBe(golden.length);
  });

  describe.each(["app", "telegram"] as const)("%s", (channel) => {
    it.each(golden)("$id reaches its handler", async ({ text, intent }) => {
      vi.mocked(mlIntent).mockResolvedValue({
        intent,
        confidence: 0.9,
        alternatives: [],
        model_version: INTENT_MODEL_VERSION,
      });
      const result = await route({
        channel,
        userId: channel === "app" ? "user" : null,
        branchId: null,
        message: maskPii(text),
        codes: extractOrderCodes(text),
      });
      const expected = EXPECTED[channel][intent];
      expect(result.reply?.answer).toBe(expected);
      expect(result.trace.route).toBe(expected ? `template:${intent}` : "chat");
    });
  });
});
