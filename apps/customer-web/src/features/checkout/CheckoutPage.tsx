import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { isAxiosError } from "axios";
import { formatIDR, PAYMENT_METHODS, type CalculatePriceRequest } from "@2m/shared";
import { errorMessage } from "../../lib/api";
import { DemoBanner } from "../../components/DemoBanner";
import { useCheckout } from "../../lib/checkout";
import { PAYMENT_METHOD_LABELS } from "../../lib/payment";
import { isRetryableCheckoutError, useAddresses, useCart, useCreateOrder, useMetaConfig, useQuote } from "../../lib/queries";
import { useToast } from "../../lib/toast";
import { cn } from "../../lib/utils";
import { IconPin } from "../../components/Icons";
import { rise } from "../../components/States";

// Until the server says which methods it offers, show only the ones that are always there.
const DEFAULT_METHODS = PAYMENT_METHODS.filter((m) => m !== "SIMULATION");

function Row({ label, value, quiet }: { label: string; value: string; quiet?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", quiet && "text-xs text-muted-foreground")}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export function CheckoutPage() {
  const { branchId = "" } = useParams();
  const toast = useToast();
  const { addressId, paymentMethod, setPaymentMethod, keyFor, endAttempt } = useCheckout();
  const navigate = useNavigate();
  const { data: addresses } = useAddresses();
  const { data: cart } = useCart(branchId);
  const createOrder = useCreateOrder(branchId);
  const { data: config } = useMetaConfig();
  const methods = config?.payment_methods ?? DEFAULT_METHODS;
  const viaMidtrans = config?.payment_provider === "midtrans" && paymentMethod !== "SIMULATION";
  const address = addresses?.find((a) => a.id === addressId);

  const req: CalculatePriceRequest | null =
    address && cart && cart.items.length > 0
      ? { branch_id: branchId, address_id: address.id, payment_method: paymentMethod as CalculatePriceRequest["payment_method"] }
      : null;
  const quote = useQuote(req);

  if (addresses && !address) return <Navigate to={`/b/${branchId}/address`} replace />;

  function place() {
    if (!req || createOrder.isPending) return;
    const idempotencyKey = keyFor(req);
    createOrder.mutate(
      { req, idempotencyKey },
      {
        onSuccess: (order) => {
          endAttempt();
          // Hosted payment page; the status page, not this redirect, decides whether the order is paid.
          if (order.status === "PENDING_PAYMENT") window.location.assign(order.invoice_url);
          else navigate(`/orders/${order.id}`);
        },
        onError: (e) => {
          const details = isAxiosError(e) ? (e.response?.data as { error?: { details?: { order_id?: string } } })?.error?.details : undefined;
          // A key whose request never got an answer stays, so pressing again replays instead of ordering twice.
          if (!isRetryableCheckoutError(e)) endAttempt();
          if (details?.order_id) navigate(`/orders/${details.order_id}`);
          toast("error", errorMessage(e));
        },
      },
    );
  }

  const b = quote.data;
  return (
    <main className="app-main">
      <h1 className="t-headline">Checkout</h1>
      <DemoBanner />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-col gap-5">
          {address && (
            <section className="card animate-rise text-sm">
              <div className="flex items-center justify-between gap-3">
                <h2 className="flex min-w-0 items-center gap-2.5">
                  <span className="ichip" data-tone="2">
                    <IconPin />
                  </span>
                  <span className="t-title truncate">{address.label}</span>
                </h2>
                <Link to={`/b/${branchId}/address`} className="btn btn-secondary btn-sm shrink-0">
                  Ubah
                </Link>
              </div>
              <p className="mt-2">{address.street}</p>
              <p className="mt-1 text-muted-foreground">
                {address.receiver_name} · {address.receiver_phone}
              </p>
            </section>
          )}

          <section className="card animate-rise space-y-3 text-sm" style={rise(1)}>
            <h2 className="t-title">Metode pembayaran</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {methods.map((m) => (
                <label key={m} className="option-row" data-selected={paymentMethod === m}>
                  <input type="radio" name="pm" checked={paymentMethod === m} onChange={() => setPaymentMethod(m)} className="size-5 shrink-0 accent-primary" />
                  {PAYMENT_METHOD_LABELS[m]}
                </label>
              ))}
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-3 lg:sticky lg:top-[5.5rem]">
          <section className="card animate-rise space-y-2 text-sm" style={rise(2)} aria-live="polite">
            {quote.isLoading && (
              <div className="space-y-2" aria-busy="true">
                <span className="sr-only">Menghitung harga…</span>
                <div className="skeleton h-4 w-2/3" />
                <div className="skeleton h-4 w-1/2" />
                <div className="skeleton h-8 w-full" />
              </div>
            )}
            {quote.isError && <p className="alert-box">{errorMessage(quote.error)}</p>}
            {b && (
              <>
                <Row label={`Subtotal (${b.total_weight_kg} kg)`} value={formatIDR(b.subtotal)} />
                <Row label={`Ongkir (±${b.route_distance_km} km)`} value={formatIDR(b.final_shipping_cost)} />
                <div className="space-y-1 rounded-md bg-background px-3 py-2">
                  <Row label="Tarif dasar" value={formatIDR(b.base_delivery_fee)} quiet />
                  {b.weight_surcharge > 0 && <Row label="Biaya berat" value={formatIDR(b.weight_surcharge)} quiet />}
                </div>
                {b.voucher_discount > 0 && <Row label="Diskon voucher" value={`−${formatIDR(b.voucher_discount)}`} />}
                {b.payment_fee > 0 && <Row label="Biaya pembayaran" value={formatIDR(b.payment_fee)} />}
                <div className="card-footer flex items-baseline justify-between gap-3">
                  <span className="t-title">Total</span>
                  <span className="t-figure text-primary-pressed">{formatIDR(b.grand_total)}</span>
                </div>
              </>
            )}
          </section>

          <button onClick={place} disabled={!b || createOrder.isPending} className="btn btn-primary btn-lg btn-block">
            {createOrder.isPending ? "Memproses…" : "Bayar"}
          </button>
          <p className="t-label text-center">Anda akan diarahkan ke halaman pembayaran{viaMidtrans && " Midtrans"}.</p>
        </aside>
      </div>
    </main>
  );
}
