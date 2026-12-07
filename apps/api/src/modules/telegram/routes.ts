import express, { Router } from "express";
import { asyncHandler } from "../../shared/http";
import { handleTelegramWebhook } from "./service";

export const telegramRoutes = Router();

// Mounted before express.json(), like the payment webhook: the body is parsed only after the secret check.
telegramRoutes.post(
  "/",
  express.raw({ type: () => true, limit: "64kb" }),
  asyncHandler(async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    res.status(await handleTelegramWebhook(rawBody, req.headers)).end();
  }),
);
