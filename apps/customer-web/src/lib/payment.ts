import type { PaymentMethod } from "@2m/shared";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  QRIS: "QRIS",
  VA_BCA: "Virtual Account BCA",
  VA_BNI: "Virtual Account BNI",
  VA_BRI: "Virtual Account BRI",
  // Midtrans serves Mandiri as a bill payment (biller code + bill key), not as a virtual account number.
  VA_MANDIRI: "Mandiri Bill Payment",
  EWALLET: "E-Wallet",
  SIMULATION: "Simulasi (demo)",
};

export const paymentMethodLabel = (method: string | null): string =>
  method ? (PAYMENT_METHOD_LABELS[method as PaymentMethod] ?? method) : "-";

export const fmtClock = (iso: string): string => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
