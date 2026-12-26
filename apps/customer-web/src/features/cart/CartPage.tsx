import { Link, useParams } from "react-router-dom";
import { formatIDR } from "@2m/shared";
import { errorMessage } from "../../lib/api";
import { useCart } from "../../lib/queries";
import { capMessage, qtyCap, useCartSync } from "../../lib/cart";
import { useToast } from "../../lib/toast";
import { IconArrowRight, IconCart } from "../../components/Icons";
import { ProductThumb } from "../../components/category";
import { QtyStepper } from "../../components/QtyStepper";
import { EmptyState, ErrorCard, PageSkeleton, rise } from "../../components/States";

export function CartPage() {
  const { branchId = "" } = useParams();
  const toast = useToast();
  const { data: cart, isLoading, isError } = useCart(branchId);
  const fail = (e: unknown) => toast("error", errorMessage(e));
  const sync = useCartSync(branchId, fail);

  if (isLoading) return <PageSkeleton />;
  if (isError || !cart) {
    return (
      <main className="app-main">
        <ErrorCard message="Gagal memuat keranjang." />
      </main>
    );
  }

  const underMin = cart.subtotal < cart.limits.min_order;
  const weightPct = Math.min(100, (cart.total_weight_kg / cart.limits.max_order_weight_kg) * 100);

  return (
    <main className="app-main">
      <h1 className="t-headline">Keranjang</h1>
      {cart.items.length === 0 ? (
        <EmptyState icon={<IconCart />} title="Keranjang kosong.">
          <Link to={`/b/${branchId}`} className="btn btn-primary mt-2">
            Belanja sekarang
          </Link>
        </EmptyState>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6">
          <ul className="list">
            {cart.items.map((i, idx) => {
              const cap = qtyCap(cart, i);
              return (
              <li key={i.product_id} className="flex animate-rise gap-3 p-3 sm:gap-4 sm:p-4" style={rise(idx)}>
                <ProductThumb src={i.image_url} category={i.category ?? ""} className="sm:size-20 sm:text-3xl" />
                <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold leading-snug">{i.name}</p>
                      <p className="t-label mt-1">
                        {formatIDR(i.price)} / {i.unit} · {i.weight_kg} kg
                      </p>
                      {i.is_ecer && <span className="pill pill-info mt-1.5">Ecer</span>}
                    </div>
                    <button
                      aria-label={`Hapus ${i.name}`}
                      onClick={() => sync.remove(i.product_id)}
                      className="btn btn-danger-quiet btn-sm shrink-0"
                    >
                      Hapus
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      <QtyStepper
                        className="w-36"
                        name={i.name}
                        qty={i.qty}
                        max={cap.max}
                        onChange={(qty) => sync.setQty(i.product_id, qty)}
                        onClamp={() => toast("error", capMessage(cart, i.name, cap))}
                      />
                      {i.qty >= i.sellable_qty && (
                        <span className="t-label">{i.qty > i.sellable_qty ? `Stok tinggal ${i.sellable_qty}` : "Stok maksimal"}</span>
                      )}
                    </div>
                    <p className="text-right font-extrabold tabular-nums tracking-tight">{formatIDR(i.line_total)}</p>
                  </div>
                </div>
              </li>
              );
            })}
          </ul>

          <aside className="card flex flex-col gap-4 lg:sticky lg:top-[5.5rem]">
            <div>
              <p className="t-label">Subtotal</p>
              <p className="t-figure mt-0.5 text-primary-pressed">{formatIDR(cart.subtotal)}</p>
            </div>
            <div className="rounded-lg bg-background p-3.5">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Berat</span>
                <span className="font-semibold tabular-nums">
                  {cart.total_weight_kg} / {cart.limits.max_order_weight_kg} kg
                </span>
              </div>
              <div className="meter mt-2">
                <div className="meter-fill" style={{ width: `${weightPct}%` }} />
              </div>
              <p className="t-label mt-2">Maksimal {cart.limits.max_qty_per_sku} per produk.</p>
            </div>
            {cart.is_bulk_order && <p className="notice">Pesanan besar: pengantaran bisa lebih lama.</p>}
            {underMin && <p className="alert-box">Minimal belanja {formatIDR(cart.limits.min_order)}.</p>}
            {underMin || sync.pending ? (
              <button disabled className="btn btn-primary btn-lg btn-block">
                {sync.pending ? "Menyimpan…" : "Lanjut"}
              </button>
            ) : (
              <Link to={`/b/${branchId}/address`} className="btn btn-primary btn-lg btn-block group">
                Lanjut ke alamat
                <IconArrowRight className="transition-transform duration-200 ease-settle group-hover:translate-x-0.5" />
              </Link>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
