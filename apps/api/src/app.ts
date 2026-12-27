import express from "express";
import { pool } from "./shared/db";
import { asyncHandler } from "./shared/http";
import { errorHandler, notFoundHandler } from "./shared/errors";
import { authRoutes } from "./modules/auth/routes";
import { ordersRoutes } from "./modules/orders/routes";
import { courierRoutes } from "./modules/courier/routes";
import { adminRoutes } from "./modules/admin/routes";
import { reviewsAdminRoutes } from "./modules/reviews/routes";
import { branchConfigRoutes } from "./modules/branch-config/routes";
import { eventsRoutes } from "./modules/events/routes";
import { branchesRoutes } from "./modules/branches/routes";
import { cartRoutes } from "./modules/cart/routes";
import { addressRoutes } from "./modules/address/routes";
import { pricingRoutes } from "./modules/pricing/routes";
import { webhooksRoutes } from "./modules/payments/routes";
import { telegramRoutes } from "./modules/telegram/routes";
import { mockPaymentsRoutes } from "./modules/payments/mock.routes";
import { metaRoutes } from "./modules/meta/routes";
import { chatRoutes } from "./modules/chat/routes";
import { catalogImageRoutes } from "./modules/catalog/images";
import { promoAdminRoutes, promoImageRoutes } from "./modules/promo/routes";
import { refundsAdminRoutes } from "./modules/refunds/routes";
import { assistantRoutes } from "./modules/ai-gateway/routes";
import { platformWalletRoutes } from "./modules/platform-wallet/routes";
import { env } from "./config/env";

export function createApp() {
  const app = express();
  app.use("/api/v1/webhooks/telegram", telegramRoutes);
  app.use("/api/v1/webhooks", webhooksRoutes);
  app.use(express.json());

  app.get(
    "/health",
    asyncHandler(async (_req, res) => {
      await pool.query("SELECT 1");
      res.json({ status: "ok" });
    }),
  );

  const v1 = express.Router();
  v1.use("/auth", authRoutes);
  v1.use("/orders", ordersRoutes);
  v1.use("/courier", courierRoutes);
  v1.use("/admin/refunds", refundsAdminRoutes);
  v1.use("/admin/reviews", reviewsAdminRoutes);
  v1.use("/admin/promo", promoAdminRoutes);
  v1.use("/admin/platform-wallet", platformWalletRoutes);
  v1.use("/admin", adminRoutes);
  v1.use("/admin", branchConfigRoutes);
  v1.use("/events", eventsRoutes);
  v1.use("/branches", branchesRoutes);
  v1.use("/cart", cartRoutes);
  v1.use("/addresses", addressRoutes);
  v1.use("/calculate-price", pricingRoutes);
  v1.use("/meta", metaRoutes);
  v1.use("/chat", chatRoutes);
  v1.use("/assistant", assistantRoutes);
  v1.use("/catalog-images", catalogImageRoutes);
  v1.use("/promo-images", promoImageRoutes);
  if (env.DEMO_MODE) {
    v1.use("/dev/mock-payments", mockPaymentsRoutes);
  }
  app.use("/api/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
