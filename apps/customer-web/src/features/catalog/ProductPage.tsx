import { Fragment, useEffect, useMemo } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { isAxiosError } from "axios";
import type { ProductDetail, ProductVariant } from "@2m/shared";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/api";
import { capMessage, qtyCap, useCartSync } from "../../lib/cart";
import { useBranches, useCart, useProduct } from "../../lib/queries";
import { useLiveStock, type LiveState } from "../../lib/liveStock";
import { useToast } from "../../lib/toast";
import { cn } from "../../lib/utils";
import { IconBack, IconCart, IconPackage, IconPlus } from "../../components/Icons";
import { CategoryIcon, categoryTone } from "../../components/category";
import { Price } from "../../components/Price";
import { QtyStepper } from "../../components/QtyStepper";
import { EmptyState, ErrorCard } from "../../components/States";
import { ProductGallery } from "./ProductGallery";

// Same thresholds as the catalogue card.
const STOCK_NOTICE_AT = 20;

const weightText = (kg: number) => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${String(kg).replace(".", ",")} kg`);

const qtyText = (n: number) => n.toLocaleString("id-ID");

// The pill always carries the live count; colour and wording follow the catalogue thresholds.
function StockLine({ p, live }: { p: ProductDetail; live: LiveState }) {
  const n = p.sellable_qty;
  const pill = n <= 0 ? "pill-danger" : n <= STOCK_NOTICE_AT ? "pill-warning" : "pill-success";
  // Keyed on the count so a change rolls the number in; the label stays put.
  const count = (
    <span key={n} className="stock-tick">
      {qtyText(n)}
    </span>
  );
  return (
    <div className="stock-live">
      <span className={cn("pill pill-dot", pill)} aria-live="polite" aria-atomic="true">
        {n <= 0 ? (
          "Stok habis"
        ) : (
          <span>
            {n <= STOCK_NOTICE_AT ? "Sisa" : "Stok"} {count} {p.unit}
          </span>
        )}
      </span>
      <span className="stock-live-meta" title={live === "live" ? "Jumlah stok diperbarui live" : undefined}>
        <span aria-hidden="true" className="live-dot" data-state={live === "live" ? "live" : "offline"} />
        {live === "live" ? "Live" : live === "connecting" ? "Menyambungkan…" : "Diperbarui berkala"}
      </span>
    </div>
  );
}

function BackLink({ branchId }: { branchId: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from the catalogue: go back, so its filters and scroll position come back too.
  const fromCatalog = (location.state as { fromCatalog?: boolean } | null)?.fromCatalog === true;
  const className = "btn btn-secondary btn-sm self-start";
  return fromCatalog ? (
    <button type="button" className={className} onClick={() => navigate(-1)}>
      <IconBack aria-hidden="true" /> Kembali ke katalog
    </button>
  ) : (
    <Link to={`/b/${branchId}`} className={className}>
      <IconBack aria-hidden="true" /> Lihat katalog
    </Link>
  );
}

// Each size is its own product page, so the link can be shared and "add to cart" takes the size on screen.
function VariantPicker({ branchId, current, variants }: { branchId: string; current: string; variants: ProductVariant[] }) {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Ukuran">
      <p className="field-label">Ukuran</p>
      <div className="flex flex-wrap gap-2">
        {variants.map((v) => (
          <button
            key={v.id}
            type="button"
            className="btn btn-secondary btn-sm"
            aria-pressed={v.id === current}
            onClick={() => {
              if (v.id === current) return;
              // Replace, so "back" still leaves the product instead of walking through the sizes.
              navigate(`/b/${branchId}/p/${v.id}`, {
                replace: true,
                state: { ...(location.state as object | null), variantSwitch: true },
              });
            }}
          >
            {v.variant_label}
            {v.is_ecer && " · Ecer"}
            {v.stock_status === "out" && " · Habis"}
          </button>
        ))}
      </div>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6" role="status" aria-busy="true" aria-label="Memuat">
      <div className="skeleton aspect-square rounded-2xl" />
      <div className="card flex flex-col gap-4 self-start">
        <div className="skeleton h-4 w-24" />
        <div className="skeleton h-10 w-3/4" />
        <div className="skeleton h-9 w-40" />
        <div className="skeleton h-12" />
        <div className="skeleton h-24" />
      </div>
    </div>
  );
}

export function ProductPage() {
  const { branchId = "", productId = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const product = useProduct(branchId, productId);
  const branch = useBranches().data?.find((b) => b.id === branchId);
  const cart = useCart(branchId, !!user).data;
  const sync = useCartSync(branchId, (e) => toast("error", errorMessage(e)));
  const productIds = useMemo(() => [productId], [productId]);
  const live = useLiveStock(branchId, productIds);

  const switched = (location.state as { variantSwitch?: boolean } | null)?.variantSwitch === true;
  // Block body: newer browsers return a Promise from scrollTo, which React would take for a cleanup.
  useEffect(() => {
    // Picking another size keeps the reader where the buttons are.
    if (!switched) window.scrollTo({ top: 0 });
  }, [productId]);

  const p = product.data;
  useEffect(() => {
    if (!p) return;
    const before = document.title;
    document.title = `${p.name} · 2M`;
    return () => {
      document.title = before;
    };
  }, [p?.name]);

  if (product.isLoading)
    return (
      <main className="app-main gap-6">
        <PageSkeleton />
      </main>
    );

  if (!p) {
    const missing = isAxiosError(product.error) && product.error.response?.status === 404;
    return (
      <main className="app-main gap-6">
        <BackLink branchId={branchId} />
        {missing ? (
          <EmptyState icon={<IconPackage />} title="Produk tidak dijual di cabang ini.">
            <p>Mungkin sudah disembunyikan toko. Cari produk lain di katalog.</p>
            <Link to={`/b/${branchId}`} className="btn btn-primary mt-2">
              Buka katalog
            </Link>
          </EmptyState>
        ) : (
          <ErrorCard message="Gagal memuat produk." onRetry={() => void product.refetch()} />
        )}
      </main>
    );
  }

  const qty = cart?.items.find((i) => i.product_id === p.id)?.qty ?? 0;
  const cap = qtyCap(cart, { product_id: p.id, weight_kg: p.weight_kg, sellable_qty: p.sellable_qty });
  const out = p.sellable_qty <= 0;
  // The list row stands in while the page loads; its empty description is not the real one yet.
  const loadingDetail = product.isPlaceholderData;
  const specs = [
    ...p.specs,
    { label: "Satuan", value: p.unit },
    { label: "Berat", value: weightText(p.weight_kg) },
    { label: "Kategori", value: p.category.charAt(0).toUpperCase() + p.category.slice(1) },
  ];

  function add() {
    if (!user) {
      navigate("/login", { state: { from: location.pathname } });
      return;
    }
    sync.add(p!);
    toast("success", `${p!.name} ditambahkan`);
  }

  return (
    <main className="app-main gap-4">
      <BackLink branchId={branchId} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
        <div className="min-w-0 md:sticky md:top-[5.5rem] md:self-start">
          <ProductGallery key={p.id} images={p.image_urls} name={p.name} category={p.category} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="card flex animate-rise flex-col gap-5 md:p-6">
          <section className="flex flex-col gap-2.5" aria-labelledby="product-name">
            <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <span className="ichip size-8 text-base" data-tone={categoryTone(p.category)}>
                <CategoryIcon category={p.category} />
              </span>
              <span className="first-letter:uppercase">
                {p.category}
                {branch && ` · ${branch.name}`}
              </span>
            </p>
            <h1 id="product-name" className="t-headline">
              {p.name}
            </h1>
            <p className="flex flex-wrap items-end gap-x-2">
              <Price price={p.price} compareAt={p.compare_at_price} className="t-figure" />
              <span className="text-sm font-semibold text-muted-foreground">
                per {p.unit} · {weightText(p.weight_kg)}
              </span>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
              <StockLine p={p} live={live} />
              {p.is_ecer && <span className="pill pill-info">Ecer · dibungkus toko</span>}
            </div>
          </section>

          {/* A group with one size on sale here reads like any other product. */}
          {p.variants.length > 1 && <VariantPicker branchId={branchId} current={p.id} variants={p.variants} />}

          <div className="flex flex-col gap-2">
            {qty > 0 ? (
              <>
                <QtyStepper
                  name={p.name}
                  qty={qty}
                  min={0}
                  max={cap.max}
                  onChange={(n) => sync.setQty(p.id, n)}
                  onClamp={() => toast("error", capMessage(cart, p.name, cap))}
                />
                <Link to={`/b/${branchId}/cart`} className="btn btn-primary btn-lg btn-block">
                  <IconCart aria-hidden="true" /> Lihat keranjang
                </Link>
              </>
            ) : (
              <button type="button" className="btn btn-primary btn-lg btn-block" disabled={out || cap.max <= 0} onClick={add}>
                <IconPlus aria-hidden="true" /> {out ? "Stok habis" : "Tambah ke keranjang"}
              </button>
            )}
            {!out && qty > 0 && qty >= cap.max && <p className="text-sm text-muted-foreground">{capMessage(cart, p.name, cap)}</p>}
          </div>
          </div>

          <section className="card flex flex-col gap-3 md:p-6" aria-labelledby="product-description">
            <div className="section-head">
              <h2 id="product-description" className="t-title">
                Deskripsi
              </h2>
            </div>
            {loadingDetail ? (
              <div className="flex flex-col gap-2" role="status" aria-busy="true" aria-label="Memuat deskripsi">
                <div className="skeleton h-4" />
                <div className="skeleton h-4 w-5/6" />
                <div className="skeleton h-4 w-2/3" />
              </div>
            ) : p.description ? (
              <p className="whitespace-pre-line leading-relaxed">{p.description}</p>
            ) : (
              <p className="text-muted-foreground">Toko belum menulis deskripsi untuk produk ini.</p>
            )}
          </section>

          <section className="card flex flex-col gap-3 md:p-6" aria-labelledby="product-specs">
            <div className="section-head">
              <h2 id="product-specs" className="t-title">
                Spesifikasi
              </h2>
            </div>
            <dl className="spec-list">
              {specs.map((s, i) => (
                <Fragment key={`${s.label}-${i}`}>
                  <dt>{s.label}</dt>
                  <dd>{s.value}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </main>
  );
}
