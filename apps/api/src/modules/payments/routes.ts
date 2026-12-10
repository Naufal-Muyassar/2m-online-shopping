import express, { Router } from "express";
import { asyncHandler } from "../../shared/http";
import { handleMidtransWebhook } from "./service";

export const webhooksRoutes = Router();

webhooksRoutes.post(
  "/midtrans",
  express.raw({ type: () => true, limit: "256kb" }),
  asyncHandler(async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    res.status(await handleMidtransWebhook(rawBody)).end();
  }),
);
