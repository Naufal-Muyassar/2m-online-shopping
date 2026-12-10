import type { PaymentMethod } from "@2m/shared";

export type InvoiceStatus = "PENDING" | "PAID" | "SETTLED" | "EXPIRED";

export interface Invoice {
  id: string;
  externalId: string;
  status: InvoiceStatus;
  amount: number;
  paidAmount: number | null;
  invoiceUrl: string;
  expiresAt: Date;
  feesPaidAmount: number | null;
  qrCodeUrl?: string;
}

export interface CreateInvoiceInput {
  externalId: string;
  amount: number;
  durationSec: number;
  description: string;
  paymentMethod: PaymentMethod;
  successRedirectUrl: string;
  failureRedirectUrl: string;
}

export interface RefundInput {
  invoiceId: string;
  amount: number;
  reason: string;
}

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
    public readonly status?: number,
  ) {
    super(message);
  }
}

export interface PaymentProvider {
  createInvoice(input: CreateInvoiceInput): Promise<Invoice>;
  getInvoice(invoiceId: string): Promise<Invoice>;
  // With retryInput a provider that cannot look up an unopened payment page may create it again under the same id.
  findInvoiceByExternalId(externalId: string, retryInput?: CreateInvoiceInput): Promise<Invoice | null>;
  getQrCode?(invoiceId: string): Promise<Uint8Array>;
  // Signature only: refunds are out of scope until the refunds module exists.
  refund(input: RefundInput): Promise<never>;
  verifyCallback(payload: unknown, token?: string): boolean;
}
