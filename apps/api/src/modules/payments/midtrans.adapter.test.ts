import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MidtransAdapter } from "./midtrans.adapter";

const cfg = { serverKey: "SB-Mid-server-test", isProduction: false };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const input = (paymentMethod: "QRIS" | "VA_BCA" | "VA_BNI" | "VA_BRI" | "VA_MANDIRI" | "EWALLET") => ({
  externalId: "ORD-261205-ABCD-1",
  amount: 45000,
  durationSec: 900,
  description: "Pesanan",
  paymentMethod,
  successRedirectUrl: "https://shop.test/orders/order-uuid/return",
  failureRedirectUrl: "https://shop.test/orders/order-uuid/return",
});

describe("MidtransAdapter", () => {
  it.each([
    ["QRIS", ["other_qris"]],
    ["VA_BCA", ["bca_va"]],
    ["VA_BNI", ["bni_va"]],
    ["VA_BRI", ["bri_va"]],
    ["VA_MANDIRI", ["echannel"]],
    ["EWALLET", ["gopay", "ovo", "dana", "shopeepay"]],
  ] as const)("creates a Snap session for %s with only its supported channels", async (method, enabledPayments) => {
    let seen: { url: string; init: RequestInit } | undefined;
    const adapter = new MidtransAdapter(cfg, (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return json({ token: "snap-token", redirect_url: "https://app.sandbox.midtrans.com/snap/v3/redirection/snap-token" }, 201);
    }) as unknown as typeof fetch);

    const invoice = await adapter.createInvoice(input(method));
    expect(seen?.url).toBe("https://app.sandbox.midtrans.com/snap/v1/transactions");
    expect((seen?.init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from(`${cfg.serverKey}:`).toString("base64")}`,
    );
    expect((seen?.init.headers as Record<string, string>)["Idempotency-Key"]).toBe(`checkout-${input(method).externalId}`);
    expect(JSON.parse(seen?.init.body as string)).toMatchObject({
      transaction_details: { order_id: input(method).externalId, gross_amount: 45000 },
      enabled_payments: enabledPayments,
      expiry: { start_time: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \+0700$/), unit: "minutes", duration: 15 },
      page_expiry: { unit: "minutes", duration: 15 },
      callbacks: { finish: input(method).successRedirectUrl },
    });
    expect(invoice).toMatchObject({
      id: input(method).externalId,
      externalId: input(method).externalId,
      status: "PENDING",
      amount: 45000,
      invoiceUrl: "https://app.sandbox.midtrans.com/snap/v3/redirection/snap-token",
    });
  });

  it("looks up transaction status by the stable order id", async () => {
    let seenUrl = "";
    const adapter = new MidtransAdapter(cfg, (async (url: string) => {
      seenUrl = url;
      return json({
        transaction_id: "tx-1",
        order_id: input("QRIS").externalId,
        transaction_status: "settlement",
        gross_amount: "45000.00",
        expiry_time: "2026-12-05 13:15:00",
      });
    }) as unknown as typeof fetch);

    await expect(adapter.getInvoice(input("QRIS").externalId)).resolves.toMatchObject({
      id: input("QRIS").externalId,
      externalId: input("QRIS").externalId,
      status: "SETTLED",
      amount: 45000,
      paidAmount: 45000,
      expiresAt: new Date("2026-12-05T13:15:00+07:00"),
    });
    expect(seenUrl).toBe(`https://api.sandbox.midtrans.com/v2/${input("QRIS").externalId}/status`);
  });

  it.each([200, 404])("reports a transaction that does not exist yet as 404 (HTTP %i)", async (httpStatus) => {
    const adapter = new MidtransAdapter(cfg, (async () =>
      json({ status_code: "404", status_message: "Transaction doesn't exist." }, httpStatus)) as unknown as typeof fetch);
    await expect(adapter.getInvoice("ORD-261205-ABCD-1")).rejects.toMatchObject({ status: 404, retryable: false });
    await expect(adapter.findInvoiceByExternalId("ORD-261205-ABCD-1")).resolves.toBeNull();
  });

  it.each([
    ["deny", "PENDING"],
    ["pending", "PENDING"],
    ["expire", "EXPIRED"],
    ["cancel", "EXPIRED"],
  ])("maps transaction status %s to %s", async (transaction_status, expected) => {
    const adapter = new MidtransAdapter(cfg, (async () =>
      json({ transaction_id: "tx-1", order_id: "ORD-261205-ABCD-1", transaction_status, gross_amount: "45000.00" })) as unknown as typeof fetch);
    await expect(adapter.getInvoice("ORD-261205-ABCD-1")).resolves.toMatchObject({ status: expected, paidAmount: null });
  });

  it("verifies Midtrans callback signatures and rejects tampering", () => {
    const callback = {
      order_id: input("QRIS").externalId,
      status_code: "200",
      gross_amount: "45000.00",
      transaction_status: "settlement",
      signature_key: createHash("sha512")
        .update(`${input("QRIS").externalId}20045000.00${cfg.serverKey}`)
        .digest("hex"),
    };
    const adapter = new MidtransAdapter(cfg);
    expect(adapter.verifyCallback(callback)).toBe(true);
    expect(adapter.verifyCallback({ ...callback, gross_amount: "45001.00" })).toBe(false);
  });
});
