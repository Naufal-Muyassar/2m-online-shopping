import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AdminOrder, OrderProof, OrderProofsResponse } from "@2m/shared";
import { Dialog } from "@2m/ui";
import { api, errorMessage } from "../../lib/api";
import { useBranch } from "../branch-config/BranchProvider";

// The signed URLs live 5 minutes; asking again a little earlier keeps an open panel's photos loadable.
const REFRESH_MS = 4 * 60_000;

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const fmtDistance = (m: number) =>
  m < 1000 ? `${m} m` : `${(m / 1000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} km`;

function ProofTile({ title, place, proof, missing }: { title: string; place: string; proof: OrderProof | null; missing: string }) {
  const [open, setOpen] = useState(false);
  if (!proof) {
    return (
      <div className="min-w-0">
        <div className="photo-tile">
          <span className="photo-tile-state text-muted-foreground">{missing}</span>
        </div>
        <p className="mt-1.5 text-sm font-semibold">{title}</p>
      </div>
    );
  }
  const where = `${fmtDistance(proof.distance_m)} dari ${place}`;
  return (
    <div className="min-w-0">
      <button type="button" className="photo-tile" onClick={() => setOpen(true)} aria-label={`Perbesar foto: ${title}`}>
        <img src={proof.photo_url} alt={title} />
      </button>
      <p className="mt-1.5 text-sm font-semibold">{title}</p>
      <p className="t-label tabular-nums">{fmtTime(proof.taken_at)}</p>
      <p className="t-label tabular-nums">{where}</p>
      {open && (
        <Dialog title={title} wide onClose={() => setOpen(false)}>
          <img src={proof.photo_url} alt={title} className="max-h-[65dvh] w-full rounded-lg bg-muted object-contain" />
          <p className="text-sm text-muted-foreground">
            {proof.courier_name ? `${proof.courier_name} · ` : ""}
            <span className="tabular-nums">
              {fmtTime(proof.taken_at)} · {where}
            </span>
          </p>
          <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
            Tutup
          </button>
        </Dialog>
      )}
    </div>
  );
}

const HAS_LEFT: readonly AdminOrder["status"][] = ["ON_DELIVERY", "DELIVERED", "FAILED"];

// The courier's photos of one order. Nothing is shown before the courier has left the shop.
export function OrderProofs({ order }: { order: AdminOrder }) {
  const { branchId } = useBranch();
  const shown = HAS_LEFT.includes(order.status);
  const query = useQuery({
    // The status is part of the key: the delivery photo appears when the order ends.
    queryKey: ["admin-order-proofs", branchId, order.id, order.status],
    queryFn: async () => (await api.get<OrderProofsResponse>(`/admin/orders/${order.id}/proofs`, { params: { branch_id: branchId } })).data,
    enabled: shown && !!branchId,
    refetchInterval: REFRESH_MS,
  });
  if (!shown) return null;

  return (
    <div>
      <h3 className="t-label mb-2">Foto bukti</h3>
      {query.isPending && (
        <div className="grid grid-cols-2 gap-3" aria-label="Memuat foto">
          <div className="skeleton aspect-square" />
          <div className="skeleton aspect-square" />
        </div>
      )}
      {query.isError && !query.data && (
        <div className="space-y-2">
          <p className="alert-box" role="alert">
            {errorMessage(query.error)}
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void query.refetch()}>
            Coba lagi
          </button>
        </div>
      )}
      {query.data && (
        <div className="grid grid-cols-2 gap-3">
          <ProofTile title="Diambil dari toko" place="toko" proof={query.data.pickup} missing="Tidak ada foto" />
          <ProofTile
            title="Sampai di alamat"
            place="alamat"
            proof={query.data.delivery}
            missing={order.status === "ON_DELIVERY" ? "Belum sampai" : "Tidak ada foto"}
          />
        </div>
      )}
    </div>
  );
}
