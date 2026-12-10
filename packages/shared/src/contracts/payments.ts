import { z } from "zod";

// Body of a Midtrans HTTP notification. The first three fields feed the signature and are kept exactly as received;
// status and amounts always come from a re-fetch.
export const midtransNotificationSchema = z
  .object({
    order_id: z.string().min(1).max(100),
    status_code: z.string().min(1),
    gross_amount: z.string().min(1),
    signature_key: z.string().min(1),
    transaction_status: z.string().min(1),
  })
  .passthrough();
export type MidtransNotification = z.infer<typeof midtransNotificationSchema>;

// GET /dev/mock-payments/:invoiceId (DEMO_MODE=true: the SIMULATION method, or every method with PAYMENT_PROVIDER=mock)
export const mockInvoiceSchema = z.object({
  invoice_id: z.string(),
  external_id: z.string(),
  order_id: z.string().uuid().nullable(),
  amount: z.number().int(),
  method: z.string(),
  status: z.enum(["PENDING", "PAID", "EXPIRED"]),
  expires_at: z.string(),
  paid_at: z.string().nullable(),
});
export type MockInvoice = z.infer<typeof mockInvoiceSchema>;
