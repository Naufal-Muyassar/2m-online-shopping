import { Link } from "react-router-dom";
import { formatIDR, type AssistantCard as Card, type StockStatus } from "@2m/shared";
import { IconChat } from "../../components/Icons";
import { StatusPill } from "../../components/StatusPill";
import { cn } from "../../lib/utils";
import { useAdminChat, type AdminChatTarget } from "./queries";

const ACTION = "btn btn-secondary btn-sm";

// The answer text names WIB, so the card must not follow the phone's own time zone.
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
const km = (value: number) => `${value.toLocaleString("id-ID")} km`;

export function AdminChatButton({
  primary = false,
  label = "Chat admin toko",
  ...target
}: AdminChatTarget & { primary?: boolean; label?: string }) {
  const admin = useAdminChat(target);
  return (
    <button
      type="button"
      onClick={admin.start}
      disabled={admin.pending}
      className={cn("btn btn-sm", primary ? "btn-primary" : "btn-secondary")}
    >
      <IconChat /> {admin.pending ? "Membuka…" : label}
    </button>
  );
}

const STOCK: Record<StockStatus, { label: string; pill: string }> = {
  available: { label: "Tersedia", pill: "pill-success" },
  low: { label: "Sisa sedikit", pill: "pill-warning" },
  out: { label: "Habis", pill: "pill-danger" },
};

function OrderCard({ card }: { card: Extract<Card, { type: "order_status" }> }) {
  const first = card.orders[0]!;
  return (
    <>
      <ul className="list" aria-label="Pesananmu">
        {card.orders.map((o) => (
          <li key={o.order_id} className="list-row flex-wrap">
            <div className="flex min-w-0 flex-1 basis-44 flex-col items-start gap-1">
              <p className="font-bold tabular-nums">{o.code}</p>
              <StatusPill status={o.status} />
              {o.eta && (
                <p className="t-label tabular-nums">
                  Perkiraan tiba {clock(o.eta.from)}–{clock(o.eta.to)} WIB
                </p>
              )}
            </div>
            <Link to={`/orders/${o.order_id}`} className={ACTION} aria-label={`Lihat pesanan ${o.code}`}>
              Lihat pesanan
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {card.more > 0 && (
          <Link to="/orders" className={ACTION}>
            {card.more} pesanan lainnya
          </Link>
        )}
        <AdminChatButton label="Chat admin" branchId={first.branch_id} orderId={first.order_id} />
      </div>
    </>
  );
}

function StockCard({ card }: { card: Extract<Card, { type: "stock" }> }) {
  return (
    <ul className="list" aria-label="Produk di cabang ini">
      {card.items.map((p) => (
        <li key={p.product_id} className="list-row flex-wrap">
          <div className="flex min-w-0 flex-1 basis-44 flex-col items-start gap-1">
            <p className="font-semibold">{p.name}</p>
            <span className="flex flex-wrap gap-1.5">
              <span className={`pill pill-dot ${STOCK[p.status].pill}`}>{STOCK[p.status].label}</span>
              {p.variant_label && <span className="pill">{p.variant_label}</span>}
              {p.is_ecer && <span className="pill pill-info">Ecer</span>}
            </span>
          </div>
          <Link to={`/b/${card.branch_id}/p/${p.product_id}`} className={ACTION} aria-label={`Lihat produk ${p.name}`}>
            Lihat produk
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ShippingCard({ card }: { card: Extract<Card, { type: "shipping" }> }) {
  // No figure at all: the saved address is outside the branch's reach.
  const outOfReach = card.basis === "address" && card.fee === null;
  const rows =
    card.basis === "rules"
      ? card.examples.map((e) => ({ label: `Jarak ${km(e.distance_km)}`, value: formatIDR(e.fee) }))
      : card.fee !== null
        ? [{ label: card.distance_km === null ? "Ongkir" : `Ongkir, ${km(card.distance_km)}`, value: formatIDR(card.fee) }]
        : [];
  return (
    <>
      {rows.length > 0 && (
        <div className="card">
          {card.address_label && <p className="mb-2 font-bold">Ke {card.address_label}</p>}
          <dl className="flex flex-col gap-1.5 text-sm">
            {rows.map((r) => (
              <div key={r.label} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd className="font-bold tabular-nums">{r.value}</dd>
              </div>
            ))}
          </dl>
          <p className="t-label mt-2">
            Belum termasuk tambahan berat di atas {card.weight_threshold_kg.toLocaleString("id-ID")} kg.
          </p>
        </div>
      )}
      {(card.basis === "rules" || outOfReach) && (
        <Link to={`/b/${card.branch_id}/address`} className={cn(ACTION, "self-start")}>
          {outOfReach ? "Ubah alamat" : "Tambah alamat"}
        </Link>
      )}
    </>
  );
}

/** Figures and buttons under an answer that came from the customer's or the branch's own data. */
export function AssistantCardView({ card }: { card: Card }) {
  return (
    <div className="flex flex-col gap-2">
      {card.type === "order_status" && <OrderCard card={card} />}
      {card.type === "stock" && <StockCard card={card} />}
      {card.type === "shipping" && <ShippingCard card={card} />}
      {card.type === "handoff" && (
        // Only this tap opens a thread; the answer itself never does.
        <div className="self-start">
          <AdminChatButton label="Chat admin" branchId={card.branch_id} orderId={card.order_id} />
        </div>
      )}
    </div>
  );
}
