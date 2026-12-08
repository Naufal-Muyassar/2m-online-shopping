import { Router } from "express";
import { adminReviewsQuerySchema, type AdminReviewsQuery } from "@2m/shared";
import { asyncHandler, validate } from "../../shared/http";
import { authenticate, branchScope, requireRole } from "../auth/middleware";
import * as service from "./service";

// Mounted at /admin/reviews. Branch admins see their branch; super_admin passes branch_id.
export const reviewsAdminRoutes = Router();

reviewsAdminRoutes.get(
  "/",
  authenticate,
  requireRole("branch_admin", "super_admin"),
  validate(adminReviewsQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const { days } = req.query as unknown as AdminReviewsQuery;
    res.json(await service.branchSummary(branchScope(req), days));
  }),
);
