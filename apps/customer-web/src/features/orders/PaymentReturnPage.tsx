import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useOrder, usePaymentCheck } from "../../lib/queries";
import { fmtClock } from "../../lib/payment";
import { IconAlert } from "../../components/Icons";
import { ErrorCard, PageSkeleton } from "../../components/States";

// Midtrans Snap (or the demo payment page) sends the customer here after the hosted page. The redirect proves nothing: the page only shows what the
// API reports, polling while the API asks the gateway, until the order leaves PENDING_PAYMENT. The
// transaction_status Midtrans adds to the URL only picks the wording while the order is still unpaid.
const PAID_AT_GATEWAY = ["settlement", "capture"];

export function PaymentReturnPage() {
  const { orderId = "" } = useParams();
  const [params] = useSearchParams();
  const { data, isError } = useOrder(orderId, 3_000);
  usePaymentCheck(orderId, data?.order.status === "PENDING_PAYMENT");

  if (isError) {
    return (
      <main className="app-main">
        <ErrorCard message="Pesanan tidak ditemukan." />
      </main>
    );
  }
  if (!data) return <PageSkeleton />;
  const order = data.order;

  if (order.status === "CANCELLED") {
    return (
      <main className="app-main">
        <div className="page-narrow flex animate-rise flex-col items-start gap-4 py-6 md:py-12">
          <span className="empty-state-icon bg-destructive-surface text-destructive">
            <IconAlert />
          </span>
          <h1 className="t-headline">Pembayaran tidak berhasil</h1>
          <p className="text-muted-foreground">Pesanan {order.code} sudah dibatalkan atau waktu pembayarannya habis.</p>
          <div className="flex flex-wrap gap-2">
            <Link to="/" className="btn btn-primary">
              Belanja lagi
            </Link>
            <Link to={`/orders/${order.id}`} className="btn btn-secondary">
              Lihat detail pesanan
            </Link>
          </div>
        </div>
      </main>
    );
  }
  if (order.status !== "PENDING_PAYMENT") return <Navigate to={`/orders/${order.id}`} replace />;

  if (!PAID_AT_GATEWAY.includes(params.get("transaction_status") ?? "")) {
    return (
      <main className="app-main">
        <div className="page-narrow flex animate-rise flex-col items-start gap-4 py-6 md:py-12" aria-live="polite">
          <h1 className="t-headline">Menunggu pembayaran</h1>
          <p className="text-muted-foreground">
            Pesanan {order.code} belum dibayar.
            {data.invoice_expires_at && ` Selesaikan sebelum pukul ${fmtClock(data.invoice_expires_at)}.`} Sudah membayar? Status di halaman ini
            diperbarui otomatis.
          </p>
          <div className="flex flex-wrap gap-2">
            {data.invoice_url && (
              <a href={data.invoice_url} className="btn btn-primary">
                Bayar sekarang
              </a>
            )}
            <Link to={`/orders/${order.id}`} className="btn btn-secondary">
              Lihat detail pesanan
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="app-main" aria-live="polite">
      <div className="page-narrow flex animate-rise flex-col items-start gap-4 py-6 md:py-12">
        <div className="skeleton size-12" aria-hidden="true" />
        <h1 className="t-headline">Memverifikasi pembayaran…</h1>
        <p className="text-muted-foreground">Jangan tutup halaman ini. Status pesanan {order.code} diperbarui otomatis.</p>
        <Link to={`/orders/${order.id}`} className="btn btn-secondary">
          Lihat detail pesanan
        </Link>
      </div>
    </main>
  );
}
