import { createHash, timingSafeEqual } from "node:crypto";
import { midtransNotificationSchema, type PaymentMethod } from "@2m/shared";
import {
  PaymentProviderError,
  type CreateInvoiceInput,
  type Invoice,
  type InvoiceStatus,
  type PaymentProvider,
  type RefundInput,
} from "./provider";

export interface MidtransConfig {
  serverKey: string;
  isProduction: boolean;
  timeoutMs?: number;
}

interface MidtransTransactionResponse {
  transaction_id?: unknown;
  order_id?: unknown;
  transaction_status?: unknown;
  gross_amount?: unknown;
  expiry_time?: unknown;
}

interface MidtransSnapResponse {
  token?: unknown;
  redirect_url?: unknown;
}

const SNAP_PAYMENTS: Record<Exclude<PaymentMethod, "SIMULATION">, string[]> = {
  QRIS: ["other_qris"],
  VA_BCA: ["bca_va"],
  VA_BNI: ["bni_va"],
  VA_BRI: ["bri_va"],
  VA_MANDIRI: ["echannel"],
  EWALLET: ["gopay", "ovo", "dana", "shopeepay"],
};

const parseAmount = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== "string" || !/^\d+(?:\.00)?$/.test(value)) return null;
  const amount = Number.parseInt(value, 10);
  return Number.isSafeInteger(amount) ? amount : null;
};

// Midtrans reports times in WIB without an offset ("2026-12-05 13:15:00"), whatever the server's own time zone is.
const WIB_OFFSET_MS = 7 * 3600_000;
const toWib = (d: Date): string => `${new Date(d.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 19).replace("T", " ")} +0700`;

function parseWib(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value.replace(" ", "T")}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseStatus(value: unknown): InvoiceStatus {
  const status = typeof value === "string" ? value.toLowerCase() : "";
  if (status === "settlement") return "SETTLED";
  if (status === "capture") return "PAID";
  // A denied attempt can be retried on the same Snap page, so it does not end the order.
  if (status === "pending" || status === "deny") return "PENDING";
  if (["expire", "cancel", "failure"].includes(status)) return "EXPIRED";
  throw new PaymentProviderError("Unexpected Midtrans transaction status", false);
}

export class MidtransAdapter implements PaymentProvider {
  private readonly auth: string;
  private readonly apiBaseUrl: string;
  private readonly snapBaseUrl: string;
  private readonly timeoutMs: number;

  constructor(
    private readonly cfg: MidtransConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.auth = `Basic ${Buffer.from(`${cfg.serverKey}:`).toString("base64")}`;
    this.apiBaseUrl = cfg.isProduction ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com";
    this.snapBaseUrl = cfg.isProduction ? "https://app.midtrans.com" : "https://app.sandbox.midtrans.com";
    this.timeoutMs = cfg.timeoutMs ?? 5000;
  }

  private async send(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<Response> {
    let response: Response;
    const isSnap = path.startsWith("/snap/");
    try {
      response = await this.fetchImpl(`${isSnap ? this.snapBaseUrl : this.apiBaseUrl}${path}`, {
        method,
        headers: {
          Authorization: this.auth,
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new PaymentProviderError(`Midtrans request failed: ${err instanceof Error ? err.name : "error"}`, true);
    }
    if (!response.ok) {
      const retryable = response.status >= 500 || response.status === 408 || response.status === 429 || response.status === 202;
      throw new PaymentProviderError(`Midtrans responded ${response.status}`, retryable, response.status);
    }
    return response;
  }

  private async requestJson(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const response = await this.send(method, path, body, idempotencyKey);
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new PaymentProviderError("Midtrans returned a non-JSON body", true);
    }
    // The status API can report an unknown transaction in the body of a 200 response.
    if ((parsed as { status_code?: unknown } | null)?.status_code === "404") {
      throw new PaymentProviderError("Midtrans transaction not found", false, 404);
    }
    return parsed;
  }

  private parseInvoice(raw: MidtransTransactionResponse, externalId: string): Invoice {
    const amount = parseAmount(raw.gross_amount);
    if (typeof raw.transaction_id !== "string" || raw.order_id !== externalId || amount === null) {
      throw new PaymentProviderError("Unexpected Midtrans transaction response", false);
    }
    const status = parseStatus(raw.transaction_status);
    return {
      id: externalId,
      externalId,
      status,
      amount,
      paidAmount: status === "PAID" || status === "SETTLED" ? amount : null,
      invoiceUrl: "",
      expiresAt: parseWib(raw.expiry_time) ?? new Date(Date.now() + 900_000),
      feesPaidAmount: null,
    };
  }

  async createInvoice(input: CreateInvoiceInput): Promise<Invoice> {
    if (input.paymentMethod === "SIMULATION") {
      throw new PaymentProviderError("Simulation payments must use the demo provider", false);
    }
    const startsAt = new Date();
    const minutes = Math.ceil(input.durationSec / 60);
    const raw = (await this.requestJson(
      "POST",
      "/snap/v1/transactions",
      {
        transaction_details: { order_id: input.externalId, gross_amount: input.amount },
        enabled_payments: SNAP_PAYMENTS[input.paymentMethod],
        // Without start_time the countdown only starts once the customer picks a channel, and the page itself lives 24 hours.
        expiry: { start_time: toWib(startsAt), unit: "minutes", duration: minutes },
        page_expiry: { unit: "minutes", duration: minutes },
        callbacks: { finish: input.successRedirectUrl },
      },
      `checkout-${input.externalId}`,
    )) as MidtransSnapResponse;
    if (typeof raw.token !== "string" || typeof raw.redirect_url !== "string") {
      throw new PaymentProviderError("Unexpected Midtrans Snap response", false);
    }
    return {
      id: input.externalId,
      externalId: input.externalId,
      status: "PENDING",
      amount: input.amount,
      paidAmount: null,
      invoiceUrl: raw.redirect_url,
      expiresAt: new Date(startsAt.getTime() + minutes * 60_000),
      feesPaidAmount: null,
    };
  }

  async getInvoice(invoiceId: string): Promise<Invoice> {
    const raw = (await this.requestJson("GET", `/v2/${encodeURIComponent(invoiceId)}/status`)) as MidtransTransactionResponse;
    const externalId = typeof raw.order_id === "string" ? raw.order_id : "";
    return this.parseInvoice(raw, externalId);
  }

  async findInvoiceByExternalId(externalId: string, retryInput?: CreateInvoiceInput): Promise<Invoice | null> {
    if (retryInput) return this.createInvoice(retryInput);
    try {
      const raw = (await this.requestJson("GET", `/v2/${encodeURIComponent(externalId)}/status`)) as MidtransTransactionResponse;
      return this.parseInvoice(raw, externalId);
    } catch (err) {
      if (err instanceof PaymentProviderError && err.status === 404) return null;
      throw err;
    }
  }

  async getQrCode(invoiceId: string): Promise<Uint8Array> {
    const raw = (await this.requestJson("GET", `/v2/${encodeURIComponent(invoiceId)}/status`)) as MidtransTransactionResponse;
    if (typeof raw.transaction_id !== "string") throw new PaymentProviderError("Midtrans transaction not found", false, 404);
    const response = await this.send("GET", `/v2/qris/${encodeURIComponent(raw.transaction_id)}/qr-code`);
    try {
      return new Uint8Array(await response.arrayBuffer());
    } catch {
      throw new PaymentProviderError("Midtrans returned an unreadable QR image", true);
    }
  }

  async refund(_input: RefundInput): Promise<never> {
    throw new PaymentProviderError("Refunds are not implemented", false);
  }

  verifyCallback(payload: unknown): boolean {
    const parsed = midtransNotificationSchema.safeParse(payload);
    if (!parsed.success) return false;
    const notification = parsed.data;
    const expected = createHash("sha512")
      .update(`${notification.order_id}${notification.status_code}${notification.gross_amount}${this.cfg.serverKey}`)
      .digest();
    const received = Buffer.from(notification.signature_key, "hex");
    return received.length === expected.length && timingSafeEqual(received, expected);
  }
}
