import { Router } from "express";
import { metaConfigResponseSchema, PAYMENT_METHODS } from "@2m/shared";
import { env } from "../../config/env";

export const metaRoutes = Router();

metaRoutes.get("/config", (_req, res) => {
  res.json(
    metaConfigResponseSchema.parse({
      demo_mode: env.DEMO_MODE,
      payment_provider: env.PAYMENT_PROVIDER,
      payment_methods: PAYMENT_METHODS.filter((method) => method !== "SIMULATION" || env.DEMO_MODE),
      live_stock_origin: env.PUBLIC_API_URL ?? env.RENDER_EXTERNAL_URL ?? null,
    }),
  );
});
