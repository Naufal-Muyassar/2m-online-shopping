// The `komplain` handler: a short apology and a card that offers the branch's admin chat
// (docs/design/ds-ae-router.md section 9). Nothing here opens a thread; only the customer's tap does.
import type { AssistantCard } from "@2m/shared";
import { assistantOrders } from "../orders/customer";
import type { Handler, RouteRequest } from "./router";

export const COMPLAINT_REPLY =
  "Maaf atas kendalanya. Admin cabang bisa membantu langsung: tekan Chat admin, lalu ceritakan masalahnya.";
// Telegram has no button to press, so it is pointed at the app instead.
export const COMPLAINT_NOTE = "Untuk keluhan tentang pesananmu, hubungi admin toko lewat menu Chat di aplikasi 2M.";
export const COMPLAINT_REPLY_TELEGRAM = `Maaf atas kendalanya. ${COMPLAINT_NOTE}`;

// The order is filled in only for a code proven to be the customer's own; its branch wins over the one being browsed.
export async function handoffCard({ userId, branchId, codes }: RouteRequest): Promise<AssistantCard> {
  const order = userId && codes.length ? (await assistantOrders(userId, codes)).orders[0] : undefined;
  return { type: "handoff", branch_id: order?.branch_id ?? branchId, order_id: order?.id ?? null };
}

export const complaintHandoff: Handler = async (req) =>
  req.channel === "app" && req.userId
    ? { answer: COMPLAINT_REPLY, card: await handoffCard(req) }
    : { answer: COMPLAINT_REPLY_TELEGRAM };
