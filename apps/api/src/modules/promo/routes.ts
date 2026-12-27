import { Router, type Request } from "express";
import { z } from "zod";
import {
  adminBranchQuerySchema,
  promoBannerInputSchema,
  promoBannerOrderSchema,
  promoImageUploadRequestSchema,
  promoPhotoInputSchema,
  promoShelfInputSchema,
  type PromoBannerInput,
  type PromoBannerOrder,
  type PromoImageUploadRequest,
  type PromoPhotoInput,
  type PromoShelfInput,
} from "@2m/shared";
import { asyncHandler, sendStoredImage, validate } from "../../shared/http";
import { promoKeyFromFile } from "../../shared/storage";
import { authenticate, branchScope, requireRole } from "../auth/middleware";
import * as service from "./service";

// Mounted at /admin/promo. Branch admins set their own branch's shop home; super_admin passes branch_id.
export const promoAdminRoutes = Router();
promoAdminRoutes.use(authenticate, requireRole("branch_admin", "super_admin"));

const idParams = z.object({ id: z.string().uuid() });
const actorOf = (req: Request): service.Actor => ({ id: req.auth!.sub, role: req.auth!.role });

promoAdminRoutes.get(
  "/",
  validate(adminBranchQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    res.json(await service.getPromo(branchScope(req)));
  }),
);

promoAdminRoutes.post(
  "/image-upload-url",
  validate(promoImageUploadRequestSchema),
  asyncHandler(async (req, res) => {
    branchScope(req);
    res.json(await service.imageUpload((req.body as PromoImageUploadRequest).content_type));
  }),
);

promoAdminRoutes.post(
  "/banners",
  validate(promoBannerInputSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.createBanner(actorOf(req), branchScope(req), req.body as PromoBannerInput));
  }),
);

promoAdminRoutes.put(
  "/banners/order",
  validate(promoBannerOrderSchema),
  asyncHandler(async (req, res) => {
    res.json({ banners: await service.orderBanners(actorOf(req), branchScope(req), (req.body as PromoBannerOrder).ids) });
  }),
);

promoAdminRoutes.put(
  "/banners/:id",
  validate(idParams, "params"),
  validate(promoBannerInputSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.updateBanner(actorOf(req), branchScope(req), req.params.id as string, req.body as PromoBannerInput));
  }),
);

promoAdminRoutes.delete(
  "/banners/:id",
  validate(idParams, "params"),
  validate(adminBranchQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    await service.deleteBanner(actorOf(req), branchScope(req), req.params.id as string);
    res.status(204).end();
  }),
);

promoAdminRoutes.put(
  "/shelf",
  validate(promoShelfInputSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.saveShelf(actorOf(req), branchScope(req), req.body as PromoShelfInput));
  }),
);

promoAdminRoutes.put(
  "/products/:id/photo",
  validate(idParams, "params"),
  validate(promoPhotoInputSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.savePhoto(actorOf(req), branchScope(req), req.params.id as string, req.body as PromoPhotoInput));
  }),
);

promoAdminRoutes.delete(
  "/products/:id/photo",
  validate(idParams, "params"),
  validate(adminBranchQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    await service.deletePhoto(actorOf(req), branchScope(req), req.params.id as string);
    res.status(204).end();
  }),
);

// Public: the photos of the shop home.
export const promoImageRoutes = Router();

const fileParams = z.object({
  file: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/),
});

promoImageRoutes.get(
  "/:file",
  validate(fileParams, "params"),
  asyncHandler(async (req, res) => {
    await sendStoredImage(res, promoKeyFromFile(req.params.file as string));
  }),
);
