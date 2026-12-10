import { env } from "../../config/env";
import { pool } from "../../shared/db";
import { MockAdapter } from "./mock.adapter";
import { PaymentProviderError, type PaymentProvider } from "./provider";
import { MidtransAdapter } from "./midtrans.adapter";
import type { PaymentMethod } from "@2m/shared";

let current: PaymentProvider | null = null;

export function getPaymentProvider(paymentMethod?: PaymentMethod): PaymentProvider {
  if (paymentMethod === "SIMULATION") {
    if (!env.DEMO_MODE) throw new PaymentProviderError("Simulation payments are only available in demo mode", false);
    return new MockAdapter(pool, env.CUSTOMER_WEB_URL);
  }
  if (!current) {
    if (env.PAYMENT_PROVIDER === "mock") {
      current = new MockAdapter(pool, env.CUSTOMER_WEB_URL);
      return current;
    }
    if (env.PAYMENT_PROVIDER === "midtrans") {
      if (!env.MIDTRANS_SERVER_KEY) throw new PaymentProviderError("Midtrans is not configured", false);
      current = new MidtransAdapter({ serverKey: env.MIDTRANS_SERVER_KEY, isProduction: env.MIDTRANS_IS_PRODUCTION });
      return current;
    }
    throw new PaymentProviderError("Midtrans is not configured", false);
  }
  return current;
}

// Paid with Midtrans test keys: no real money moved, so the order is marked like a simulated one.
export const isSandboxPayment = (): boolean => current instanceof MidtransAdapter && !env.MIDTRANS_IS_PRODUCTION;

// Tests inject a fake provider; pass null to fall back to the env-configured provider.
export function setPaymentProvider(provider: PaymentProvider | null): void {
  current = provider;
}
