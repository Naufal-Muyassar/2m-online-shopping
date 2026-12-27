import { Router } from "express";
import {
  courierClaimRequestSchema,
  courierWithdrawalSlipParamsSchema,
  courierItemParamsSchema,
  courierLedgerQuerySchema,
  courierOrderStatusRequestSchema,
  courierReleaseRequestSchema,
  courierStatusRequestSchema,
  orderIdParamsSchema,
  pickItemRequestSchema,
  pingsRequestSchema,
  proofRegisterRequestSchema,
  type CourierClaimRequest,
  type CourierLedgerQuery,
  type CourierOrderStatusRequest,
  type CourierReleaseRequest,
  type CourierStatusRequest,
  type PickItemRequest,
  type PingsRequest,
  type ProofRegisterRequest,
} from "@2m/shared";
import { asyncHandler, sendPdf, validate } from "../../shared/http";
import { authenticate, requireActiveAccount, requireRole } from "../auth/middleware";
import * as earnings from "../earnings/service";
import { courierOrderRoute } from "../orders/tracking";
import * as service from "./service";

export const courierRoutes = Router();

courierRoutes.use(authenticate, requireRole("courier"));

courierRoutes.get(
  "/me",
  asyncHandler(async (req, res) => {
    res.json(await service.me(req.auth!.sub));
  }),
);

courierRoutes.get(
  "/balance",
  asyncHandler(async (req, res) => {
    res.json(await earnings.courierBalance(req.auth!.sub));
  }),
);

courierRoutes.get(
  "/balance/history",
  validate(courierLedgerQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const { cursor, limit } = req.query as unknown as CourierLedgerQuery;
    res.json(await earnings.courierHistory(req.auth!.sub, { cursor, limit }));
  }),
);

courierRoutes.get(
  "/balance/withdrawals/:entryId/slip",
  validate(courierWithdrawalSlipParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    sendPdf(res, await earnings.courierWithdrawalSlip(req.auth!.sub, req.params.entryId as string));
  }),
);

courierRoutes.put(
  "/status",
  validate(courierStatusRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.setStatus(req.auth!.sub, (req.body as CourierStatusRequest).status));
  }),
);

courierRoutes.get(
  "/jobs",
  asyncHandler(async (req, res) => {
    res.json(await service.listJobs(req.auth!.sub));
  }),
);

courierRoutes.post(
  "/jobs/:id/claim",
  validate(orderIdParamsSchema, "params"),
  validate(courierClaimRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.claimJob(req.auth!.sub, req.params.id as string, req.body as CourierClaimRequest));
  }),
);

courierRoutes.get(
  "/orders",
  asyncHandler(async (req, res) => {
    res.json(await service.listOrders(req.auth!.sub));
  }),
);

courierRoutes.patch(
  "/orders/:id/items/:itemId",
  validate(courierItemParamsSchema, "params"),
  validate(pickItemRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(
      await service.pickItem(req.auth!.sub, req.params.id as string, req.params.itemId as string, req.body as PickItemRequest),
    );
  }),
);

courierRoutes.post(
  "/orders/:id/release",
  validate(orderIdParamsSchema, "params"),
  validate(courierReleaseRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.releaseOrder(req.auth!.sub, req.params.id as string, req.body as CourierReleaseRequest));
  }),
);

// Road route from the courier's last ping to the destination; the PWA polls it while the order is open.
courierRoutes.get(
  "/orders/:id/route",
  validate(orderIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    res.json(await courierOrderRoute(req.auth!.sub, req.params.id as string));
  }),
);

courierRoutes.get(
  "/orders/:id",
  validate(orderIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    res.json(await service.getOrder(req.auth!.sub, req.params.id as string));
  }),
);

courierRoutes.post(
  "/orders/:id/status",
  requireActiveAccount,
  validate(orderIdParamsSchema, "params"),
  validate(courierOrderStatusRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.updateOrderStatus(req.auth!.sub, req.params.id as string, req.body as CourierOrderStatusRequest));
  }),
);

// The goods at the shop, before the courier may leave (PICKING → ON_DELIVERY).
courierRoutes.post(
  "/orders/:id/pickup-proof/upload-url",
  validate(orderIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    res.json(await service.pickupProofUploadUrl(req.auth!.sub, req.params.id as string));
  }),
);

courierRoutes.post(
  "/orders/:id/pickup-proof",
  validate(orderIdParamsSchema, "params"),
  validate(proofRegisterRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.registerPickupProof(req.auth!.sub, req.params.id as string, req.body as ProofRegisterRequest));
  }),
);

courierRoutes.post(
  "/orders/:id/proof/upload-url",
  validate(orderIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    res.json(await service.proofUploadUrl(req.auth!.sub, req.params.id as string));
  }),
);

courierRoutes.post(
  "/orders/:id/proof",
  validate(orderIdParamsSchema, "params"),
  validate(proofRegisterRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.registerProof(req.auth!.sub, req.params.id as string, req.body as ProofRegisterRequest));
  }),
);

courierRoutes.post(
  "/pings",
  validate(pingsRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.recordPings(req.auth!.sub, req.body as PingsRequest));
  }),
);
