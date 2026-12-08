// The `cek_pesanan` handler: answers from the customer's own orders with fixed sentences, no LLM
// (docs/design/ds-ae-router.md section 4). The sentences carry no code, name or address; the card does the pointing.
import type { AssistantCard, OrderStatus } from "@2m/shared";
import { assistantOrders, type AssistantOrder } from "../orders/customer";
import { getTracking } from "../orders/tracking";
import type { Handler } from "./router";

export const ORDER_IN_APP =
  "Asisten di Telegram tidak bisa melihat pesanan. Cek status pesanan di menu Pesanan pada aplikasi 2M, " +
  "atau hubungi admin toko lewat menu Chat di aplikasi.";
export const ORDER_NOT_YOURS = "Pesanan dengan kode itu tidak ada di akunmu. Cek lagi kodenya di menu Pesanan.";
export const NO_ACTIVE_ORDER = "Kamu belum punya pesanan yang sedang berjalan.";

type CardOrder = Extract<AssistantCard, { type: "order_status" }>["orders"][number];
type Eta = CardOrder["eta"];

const WITH_ETA: readonly OrderStatus[] = ["PICKING", "READY", "ASSIGNED", "ON_DELIVERY"];
const FIVE_MIN = 5 * 60_000;

const ZONE = { timeZone: "Asia/Jakarta" } as const;
const clockFormat = new Intl.DateTimeFormat("id-ID", { ...ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayFormat = new Intl.DateTimeFormat("id-ID", { ...ZONE, day: "numeric", month: "short" });
// id-ID writes 14.10; the replace covers an ICU build that would write 14:10.
const clock = (d: Date) => clockFormat.format(d).replace(":", ".");

// The model's window when the order has one, else the live route's estimate once a courier is on the way.
async function arrival(userId: string, o: AssistantOrder): Promise<Eta> {
  if (!WITH_ETA.includes(o.status)) return null;
  if (o.arrive_from && o.arrive_to) {
    return { from: o.arrive_from.toISOString(), to: o.arrive_to.toISOString(), source: "model" };
  }
  if (o.status !== "ON_DELIVERY") return null;
  // An answer without a time still beats none, so a routing failure is not allowed to lose it.
  const tracking = await getTracking(userId, o.id).catch(() => null);
  if (!tracking?.active || tracking.eta_minutes === null) return null;
  const at = new Date(Math.round((Date.now() + tracking.eta_minutes * 60_000) / FIVE_MIN) * FIVE_MIN).toISOString();
  return { from: at, to: at, source: "route" };
}

function arrivalText(status: OrderStatus, eta: Eta, late: boolean): string {
  if (late) {
    return status === "ON_DELIVERY"
      ? ", sedikit melewati perkiraan, kurir masih dalam perjalanan"
      : ", sedikit melewati perkiraan";
  }
  if (!eta) return "";
  if (eta.source === "route") return `, perkiraan tiba sekitar ${clock(new Date(eta.from))} WIB`;
  return `, perkiraan tiba ${clock(new Date(eta.from))}–${clock(new Date(eta.to))} WIB`;
}

function sentence(subject: string, o: AssistantOrder, arrivalPart: string): string {
  switch (o.status) {
    case "PENDING_PAYMENT":
      return `${subject} menunggu pembayaran. Selesaikan sebelum batas waktu di halaman pesanan.`;
    case "PAID":
    case "ACCEPTED":
      return `${subject} sudah dibayar dan sedang disiapkan toko.`;
    case "PICKING":
    case "READY":
    case "ASSIGNED":
      return `${subject} sedang disiapkan untuk diantar${arrivalPart}.`;
    case "ON_DELIVERY":
      return `${subject} sedang diantar kurir${arrivalPart}.`;
    case "DELIVERED": {
      const at = o.delivered_at;
      if (!at) return `${subject} sudah diterima.`;
      const day = dayFormat.format(at) === dayFormat.format(new Date()) ? "" : ` ${dayFormat.format(at)}`;
      return `${subject} sudah diterima${day} pukul ${clock(at)} WIB.`;
    }
    case "FAILED":
      return `${subject} gagal diantar. Hubungi admin toko lewat menu Chat.`;
    default:
      // CANCELLED; CREATED never leaves the query.
      return `${subject} dibatalkan.`;
  }
}

export const orderStatus: Handler = async ({ channel, userId, codes }) => {
  // Telegram has no account, so there is nothing to look up there, code or not.
  if (channel !== "app" || !userId) return { answer: ORDER_IN_APP };

  const { orders, more } = await assistantOrders(userId, codes);
  if (!orders.length) return { answer: codes.length ? ORDER_NOT_YOURS : NO_ACTIVE_ORDER };

  const lines: string[] = [];
  const items: CardOrder[] = [];
  for (const [i, o] of orders.entries()) {
    const found = await arrival(userId, o);
    const late = found !== null && Date.parse(found.to) < Date.now();
    // A window that has passed is not worth showing, in the text or on the card.
    const eta = late ? null : found;
    const subject = orders.length > 1 ? `Pesanan ke-${i + 1}` : "Pesananmu";
    lines.push(sentence(subject, o, arrivalText(o.status, eta, late)));
    items.push({
      order_id: o.id,
      branch_id: o.branch_id,
      code: o.code,
      status: o.status,
      eta,
      tracking_available: o.status === "ON_DELIVERY",
    });
  }
  if (more > 0) lines.push(`…dan ${more} lainnya di menu Pesanan.`);
  return { answer: lines.join(" "), card: { type: "order_status", orders: items, more } };
};
