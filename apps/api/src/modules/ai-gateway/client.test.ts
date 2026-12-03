import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { env } from "../../config/env";
import { mlIntent } from "./client";

const answer = {
  intent: "cek_pesanan",
  confidence: 0.8,
  alternatives: [{ intent: "komplain", confidence: 0.1 }],
  model_version: "intent-v1-a-00000000",
};

let reply: { status: number; body: unknown };
let call: { path?: string; key?: string; body?: unknown };
let ml: Server;

beforeAll(async () => {
  ml = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      // The client checks /health first when ml-api may be asleep (the first call here).
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok" }));
        return;
      }
      call = { path: req.url, key: req.headers["x-internal-key"] as string, body: JSON.parse(raw) };
      res.writeHead(reply.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => ml.listen(0, "127.0.0.1", resolve));
  env.ML_API_URL = `http://127.0.0.1:${(ml.address() as AddressInfo).port}`;
  env.ML_API_KEY = "test-internal-key";
});

afterAll(() => {
  ml.closeAllConnections();
  ml.close();
});

describe("mlIntent", () => {
  it("posts the text with the internal key and returns the answer", async () => {
    reply = { status: 200, body: answer };
    await expect(mlIntent("pesanan saya mana")).resolves.toEqual(answer);
    expect(call).toEqual({ path: "/v1/intent", key: "test-internal-key", body: { text: "pesanan saya mana" } });
  });

  it("treats an answer outside the contract as unavailable", async () => {
    reply = { status: 200, body: { ...answer, intent: "lainnya" } };
    await expect(mlIntent("halo")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
  });

  it.each([
    [413, "AI_INPUT_TOO_LONG"],
    [503, "AI_UNAVAILABLE"],
    [401, "AI_UNAVAILABLE"],
  ])("maps HTTP %i to %s", async (status, code) => {
    reply = { status, body: {} };
    await expect(mlIntent("halo")).rejects.toMatchObject({ code });
  });
});
