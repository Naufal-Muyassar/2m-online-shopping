import { z } from "zod";
import { COURIER_STATUSES, FAILED_REASONS, ORDER_STATUSES } from "../constants";

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const courierMeSchema = z.object({
  user_id: z.string().uuid(),
  name: z.string(),
  branch_id: z.string().uuid(),
  partner_id: z.string().uuid(),
  status: z.enum(COURIER_STATUSES),
  last_status_change: z.string(),
  last_ping_at: z.string().nullable(),
});
export type CourierMe = z.infer<typeof courierMeSchema>;

// PUT /courier/status
export const COURIER_TOGGLE_STATUSES = ["IDLE", "OFFLINE"] as const;
export const courierStatusRequestSchema = z.object({ status: z.enum(COURIER_TOGGLE_STATUSES) });
export type CourierStatusRequest = z.infer<typeof courierStatusRequestSchema>;
export const courierStatusResponseSchema = z.object({ status: z.enum(COURIER_STATUSES) });
export type CourierStatusResponse = z.infer<typeof courierStatusResponseSchema>;

export const courierOrderItemSchema = z.object({
  id: z.string().uuid(),
  sku: z.string(),
  name: z.string(),
  qty: z.number().int(),
  weight_kg: z.number(),
  picked_qty: z.number().int().min(0),
  // Packed or weighed by the shop, not a factory pack.
  is_ecer: z.boolean(),
});

export const courierOrderSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.enum(ORDER_STATUSES),
  return_pending: z.boolean(),
  grand_total: z.number().int(),
  ready_at: z.string().nullable(),
  delivered_at: z.string().nullable(),
  updated_at: z.string(),
  items: z.array(courierOrderItemSchema),
  address: z.object({
    street: z.string(),
    rt_rw: z.string().nullable(),
    unit: z.string().nullable(),
    courier_note: z.string().nullable(),
    receiver_name: z.string(),
    receiver_phone: z.string(),
    lat,
    lng,
  }),
});
export type CourierOrder = z.infer<typeof courierOrderSchema>;

// GET /courier/orders
export const courierOrdersResponseSchema = z.object({
  active: z.array(courierOrderSchema),
  recent: z.array(courierOrderSchema),
});
export type CourierOrdersResponse = z.infer<typeof courierOrdersResponseSchema>;

// GET /courier/jobs: receiver, full address and pin stay hidden until the job is claimed
export const courierJobSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  accepted_at: z.string().nullable(),
  item_count: z.number().int(),
  total_weight_kg: z.number(),
  route_distance_km: z.number().nullable(),
  courier_wage: z.number().int().nullable(),
  area_hint: z.string(),
});
export type CourierJob = z.infer<typeof courierJobSchema>;
export const courierJobsResponseSchema = z.object({
  jobs: z.array(courierJobSchema),
  can_claim: z.boolean(),
  reason: z.enum(["OFFLINE", "BUSY"]).optional(),
});
export type CourierJobsResponse = z.infer<typeof courierJobsResponseSchema>;

// POST /courier/jobs/:id/claim → CourierOrder
export const courierClaimRequestSchema = z.object({
  lat,
  lng,
  accuracy: z.number().min(0),
  client_ts: z.string().datetime({ offset: true }),
  idempotency_key: z.string().uuid(),
});
export type CourierClaimRequest = z.infer<typeof courierClaimRequestSchema>;

// PATCH /courier/orders/:id/items/:itemId
export const courierItemParamsSchema = z.object({ id: z.string().uuid(), itemId: z.string().uuid() });
export const pickItemRequestSchema = z.object({ picked_qty: z.number().int().min(0) });
export type PickItemRequest = z.infer<typeof pickItemRequestSchema>;
export const pickItemResponseSchema = z.object({ id: z.string().uuid(), picked_qty: z.number().int().min(0) });
export type PickItemResponse = z.infer<typeof pickItemResponseSchema>;

// POST /courier/orders/:id/release (PICKING → ACCEPTED)
export const courierReleaseRequestSchema = z.object({ reason: z.string().trim().min(1).max(200) });
export type CourierReleaseRequest = z.infer<typeof courierReleaseRequestSchema>;

// POST /courier/orders/:id/status
export const COURIER_STATUS_TARGETS = ["ON_DELIVERY", "DELIVERED", "FAILED"] as const;
export const courierOrderStatusRequestSchema = z.object({
  to: z.enum(COURIER_STATUS_TARGETS),
  lat,
  lng,
  accuracy: z.number().min(0),
  client_ts: z.string().datetime({ offset: true }),
  idempotency_key: z.string().uuid(),
  reason: z.enum(FAILED_REASONS).optional(),
  note: z.string().max(500).optional(),
});
export type CourierOrderStatusRequest = z.infer<typeof courierOrderStatusRequestSchema>;

// POST /courier/orders/:id/proof/upload-url (no body, ON_DELIVERY) and /pickup-proof/upload-url (no body, PICKING)
export const proofUploadUrlResponseSchema = z.object({
  upload_url: z.string().url(),
  photo_key: z.string(),
});
export type ProofUploadUrlResponse = z.infer<typeof proofUploadUrlResponseSchema>;

// POST /courier/orders/:id/proof and /pickup-proof
export const proofRegisterRequestSchema = z.object({
  photo_key: z.string().min(1).max(200),
  lat,
  lng,
});
export type ProofRegisterRequest = z.infer<typeof proofRegisterRequestSchema>;
export const proofRegisterResponseSchema = z.object({ photo_key: z.string() });
export type ProofRegisterResponse = z.infer<typeof proofRegisterResponseSchema>;

// POST /courier/pings
export const pingSchema = z.object({
  lat,
  lng,
  accuracy: z.number().min(0),
  battery: z.number().int().min(0).max(100).optional(),
  order_id: z.string().uuid().optional(),
  client_ts: z.string().datetime({ offset: true }),
});
export const pingsRequestSchema = z.object({ pings: z.array(pingSchema).min(1).max(50) });
export type PingsRequest = z.infer<typeof pingsRequestSchema>;
export const pingsResponseSchema = z.object({ accepted: z.number().int() });
export type PingsResponse = z.infer<typeof pingsResponseSchema>;
