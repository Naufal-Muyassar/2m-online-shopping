import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CustomerCancelOrderRequest } from "@2m/shared";
import { api, errorMessage } from "../../lib/api";
import { fmtClock } from "../../lib/payment";

export function PendingPaymentCard({ orderId, invoiceUrl, expiresAt }: { orderId: string; invoiceUrl: string | null; expiresAt: string | null }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  // One key per order on screen: pressing again after a lost response replays the same cancellation.
  const key = useRef(crypto.randomUUID());
  const cancel = useMutation({
    mutationFn: async () => {
      const body: CustomerCancelOrderRequest = { reason: "CUSTOMER_CANCELLED", idempotency_key: key.current };
      await api.post(`/orders/${orderId}/cancel`, body);
    },
    // Also on failure: "not cancellable" means the page is behind.
    onSettled: () => qc.invalidateQueries({ queryKey: ["order", orderId] }),
  });

  return (
    <section className="notice flex flex-col items-start gap-3" aria-live="polite">
      {confirming ? (
        <>
          <p>Batalkan pesanan ini? Pesanan yang dibatalkan tidak bisa dibayar lagi.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => cancel.mutate()} disabled={cancel.isPending} className="btn btn-danger">
              {cancel.isPending ? "Membatalkan…" : "Ya, batalkan"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={cancel.isPending} className="btn btn-secondary">
              Tidak jadi
            </button>
          </div>
        </>
      ) : (
        <>
          <p>Pesanan menunggu pembayaran{expiresAt ? ` sampai pukul ${fmtClock(expiresAt)}` : ""}.</p>
          <div className="flex flex-wrap gap-2">
            {invoiceUrl && (
              <a href={invoiceUrl} className="btn btn-primary">
                Bayar sekarang
              </a>
            )}
            <button type="button" onClick={() => setConfirming(true)} className="btn btn-danger-quiet">
              Batalkan pesanan
            </button>
          </div>
        </>
      )}
      {cancel.isError && <p className="alert-box">{errorMessage(cancel.error)}</p>}
    </section>
  );
}
