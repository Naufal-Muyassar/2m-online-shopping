import { z } from "zod";
import { ORDER_STATUSES } from "../constants";

// Longer questions are refused with 413 AI_INPUT_TOO_LONG; same limit as contracts/ml-api.openapi.json.
export const ASSISTANT_MESSAGE_MAX = 500;

export const ASSISTANT_INTENTS = [
  "cek_pesanan",
  "tanya_ongkir",
  "tanya_produk",
  "info_umum",
  "komplain",
  "di_luar_konteks",
] as const;
export type AssistantIntent = (typeof ASSISTANT_INTENTS)[number];

const uuid = z.string().uuid();

// POST /assistant/ask. Send back the returned thread_id to keep the conversation's context.
export const assistantAskRequestSchema = z.object({
  // The hard cap only bounds the work done before the real length check answers AI_INPUT_TOO_LONG.
  message: z.string().trim().min(1).max(10_000),
  thread_id: uuid.optional(),
  branch_id: uuid.optional(),
});
export type AssistantAskRequest = z.infer<typeof assistantAskRequestSchema>;

export const assistantSourceSchema = z.object({ id: z.string(), title: z.string() });
export type AssistantSource = z.infer<typeof assistantSourceSchema>;

const rupiah = z.number().int().min(0);
const time = z.string().datetime({ offset: true });

// Buttons and figures shown next to an answer that came from the customer's or the branch's own data. The answer
// text never depends on it, and history does not keep it.
export const assistantCardSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("order_status"),
    orders: z
      .array(
        z.object({
          order_id: uuid,
          branch_id: uuid,
          code: z.string(),
          status: z.enum(ORDER_STATUSES),
          eta: z.object({ from: time, to: time, source: z.enum(["model", "route"]) }).nullable(),
          tracking_available: z.boolean(),
        }),
      )
      .min(1)
      .max(3),
    more: z.number().int().min(0),
  }),
  z.object({
    type: z.literal("stock"),
    branch_id: uuid,
    // The variant group the answer is about; null when it is about none or several
    group_name: z.string().nullable(),
    items: z
      .array(
        z.object({
          product_id: uuid,
          name: z.string(),
          status: z.enum(["available", "low", "out"]),
          variant_label: z.string().nullable(),
          is_ecer: z.boolean(),
        }),
      )
      .min(1)
      .max(3),
  }),
  z.object({
    type: z.literal("shipping"),
    branch_id: uuid,
    basis: z.enum(["address", "rules"]),
    fee: rupiah.nullable(),
    distance_km: z.number().min(0).nullable(),
    address_label: z.string().nullable(),
    examples: z.array(z.object({ distance_km: z.number().min(0), fee: rupiah })).max(3),
    weight_threshold_kg: z.number().min(0),
  }),
  z.object({ type: z.literal("handoff"), branch_id: uuid.nullable(), order_id: uuid.nullable() }),
]);
export type AssistantCard = z.infer<typeof assistantCardSchema>;

export const assistantAskResponseSchema = z.object({
  answer: z.string(),
  intent: z.enum(ASSISTANT_INTENTS),
  sources: z.array(assistantSourceSchema),
  fallback_used: z.boolean(),
  thread_id: uuid,
  remaining_today: z.number().int().min(0),
  card: assistantCardSchema.optional(),
});
export type AssistantAskResponse = z.infer<typeof assistantAskResponseSchema>;

// GET /assistant/history: the caller's own answered questions, newest first. cursor is the previous next_cursor.
export const assistantHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: uuid.optional(),
});
export type AssistantHistoryQuery = z.infer<typeof assistantHistoryQuerySchema>;

export const assistantHistoryItemSchema = z.object({
  id: uuid,
  thread_id: uuid,
  // Personal data is masked, exactly as it was stored.
  message: z.string(),
  answer: z.string(),
  intent: z.enum(ASSISTANT_INTENTS),
  fallback_used: z.boolean(),
  created_at: z.string(),
});
export type AssistantHistoryItem = z.infer<typeof assistantHistoryItemSchema>;

export const assistantHistoryResponseSchema = z.object({
  items: z.array(assistantHistoryItemSchema),
  next_cursor: uuid.nullable(),
});
export type AssistantHistoryResponse = z.infer<typeof assistantHistoryResponseSchema>;
