import { Router } from "express";
import { z } from "zod";
import { asyncHandler, sendStoredImage, validate } from "../../shared/http";
import { catalogKeyFromFile } from "../../shared/storage";

// Public: catalogue photos for product cards and pages. Each upload gets a fresh key, so a file never changes.
export const catalogImageRoutes = Router();

const fileParams = z.object({
  file: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/),
});

catalogImageRoutes.get(
  "/:file",
  validate(fileParams, "params"),
  asyncHandler(async (req, res) => {
    await sendStoredImage(res, catalogKeyFromFile(req.params.file as string));
  }),
);
