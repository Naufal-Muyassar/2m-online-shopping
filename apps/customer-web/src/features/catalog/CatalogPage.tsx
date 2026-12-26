import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { SignPanel } from "@2m/brand";
import { formatIDR, type Product } from "@2m/shared";
import { CATALOG_SEARCH_ID } from "../../app/Layout";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/api";
import { useBranches, useCart, useProducts } from "../../lib/queries";
import { capMessage, qtyCap, useCartSync, type CapReason } from "../../lib/cart";
import { useToast } from "../../lib/toast";
import { cn } from "../../lib/utils";
import { CategoryIcon, categoryTone } from "../../components/category";
import { BottomSheet } from "../../components/BottomSheet";
import { IconArrowRight, IconClose, IconFilter, IconGrid, IconPlus, IconSearch } from "../../components/Icons";
import { QtyStepper } from "../../components/QtyStepper";
import { EmptyState, ErrorCard, rise } from "../../components/States";

// Exact remaining stock is shown only at or below this level.
const STOCK_NOTICE_AT = 20;

const PRODUCT_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 md:gap-4 lg:grid-cols-3 xl:grid-cols-4";

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// Three goods this branch really sells, one per category, each on its category's pastel. Photos first, icons for the rest.
function Shelf({ products }: { products: Product[] }) {
  const picks: Product[] = [];
  for (const p of [...products].sort((x, y) => Number(!!y.image_url) - Number(!!x.image_url))) {
    if (picks.length === 3) break;
    if (!picks.some((k) => categoryTone(k.category) === categoryTone(p.category))) picks.push(p);
  }
  if (picks.length < 3) return null;
  return (
    <div aria-hidden="true" className="hidden shrink-0 items-end gap-3 sm:flex">
      {picks.map((p, i) => (
        <span
          key={p.id}
          data-tone={categoryTone(p.category)}
          className={cn(
            "tone-fill flex items-center justify-center overflow-hidden rounded-2xl text-5xl",
            i === 1 ? "h-44 w-32 lg:h-52 lg:w-40" : "h-32 w-28 lg:h-40 lg:w-32",
            i === 2 && "hidden lg:flex",
          )}
        >
          {/* Multiply lets the white paper around a pack take the pastel. */}
          {p.image_url ? <img src={p.image_url} alt="" className="size-full object-contain p-2 mix-blend-multiply" /> : <CategoryIcon category={p.category} />}
        </span>
      ))}
    </div>
  );
}

interface CardProps {
  product: Product;
  href: string;
  index: number;
  qty: number;
  cap: { max: number; reason: CapReason };
  onAdd: () => void;
  onSetQty: (qty: number) => void;
  onClamp: () => void;
}

function ProductCard({ product: p, href, index, qty, cap, onAdd, onSetQty, onClamp }: CardProps) {
  const out = p.sellable_qty <= 0;
  const low = p.sellable_qty <= STOCK_NOTICE_AT;
  const limit = cap.max;
  const atLimit = !out && qty >= limit;

  return (
    <li className="product-card animate-rise" style={rise(index)}>
      {/* The photo and the text open the product page; the cart controls below stay separate. */}
      <Link to={href} state={{ fromCatalog: true }} className="product-card-link">
        <div data-tone={categoryTone(p.category)} className={cn("product-card-photo text-5xl", !p.image_url && "tone-fill", out && "opacity-55")}>
          {p.image_url ? <img src={p.image_url} alt="" loading="lazy" decoding="async" /> : <CategoryIcon category={p.category} />}
          {(out || atLimit || low) && (
            <span className={cn("pill absolute left-2 top-2", out ? "pill-danger" : atLimit ? "pill-info" : "pill-warning")}>
              {out ? "Habis" : atLimit ? (cap.reason === "weight" ? "Berat penuh" : "Batas tercapai") : `Stok: ${p.sellable_qty}`}
            </span>
          )}
        </div>
        <div className="mt-3 flex flex-1 flex-col px-0.5">
          <p className="line-clamp-2 text-sm font-bold leading-snug">{p.name}</p>
          <p className="t-label mt-1">
            per {p.unit} · {p.weight_kg} kg
          </p>
          {(p.is_ecer || p.variant_count > 1) && (
            <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {p.is_ecer && <span className="pill pill-info">Ecer</span>}
              {p.variant_count > 1 && <span className="t-label">{p.variant_count} ukuran</span>}
            </p>
          )}
          <p className="mt-auto pt-2 text-lg font-extrabold tabular-nums tracking-tight text-primary-pressed">{formatIDR(p.price)}</p>
        </div>
      </Link>
      {qty > 0 ? (
        <QtyStepper
          className="mt-2.5"
          name={p.name}
          qty={qty}
          min={0}
          max={limit}
          onChange={onSetQty}
          onClamp={onClamp}
        />
      ) : (
        <button type="button" disabled={out || limit <= 0} onClick={onAdd} aria-label={`Tambah ${p.name}`} className="btn btn-soft btn-block mt-2.5">
          <IconPlus /> Tambah
        </button>
      )}
    </li>
  );
}

const CategoryChip = ({ category }: { category: string | undefined }) => (
  <span className="ichip" data-tone={category ? categoryTone(category) : undefined}>
    {category ? <CategoryIcon category={category} /> : <IconGrid />}
  </span>
);

// Phone only: the category chips live in a bottom sheet behind one filter button, so the search row stays a single line.
function CategorySheet({
  categories,
  value,
  onPick,
  onClose,
}: {
  categories: string[];
  value: string | undefined;
  onPick: (c: string | undefined) => void;
  onClose: () => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>("[aria-pressed='true']")?.focus({ preventScroll: true });
    // The chips come back from md up, so the sheet has nothing left to do there.
    const wide = window.matchMedia("(min-width: 768px)");
    const onWide = () => {
      if (wide.matches) onClose();
    };
    wide.addEventListener("change", onWide);
    return () => wide.removeEventListener("change", onWide);
  }, [onClose]);

  return (
    <BottomSheet labelledBy="category-sheet-title" onClose={onClose}>
      {(close) => (
        <>
          <div data-sheet-drag className="flex touch-none items-center justify-between gap-3">
            <h2 id="category-sheet-title" className="t-title">
              Kategori
            </h2>
            <button type="button" onClick={close} aria-label="Tutup" className="icon-btn">
              <IconClose />
            </button>
          </div>
          <ul ref={listRef} className="grid grid-cols-2 gap-2">
            {[undefined, ...categories].map((c) => (
              <li key={c ?? "all"}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(c);
                    close();
                  }}
                  aria-pressed={value === c}
                  className="cat-item bg-background capitalize"
                >
                  <CategoryChip category={c} />
                  <span className="truncate">{c ?? "Semua"}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </BottomSheet>
  );
}

export function CatalogPage() {
  const { branchId = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  // Filters live in the URL, so going back from a product page lands on the same category, search and page.
  const [params, setParams] = useSearchParams();
  const category = params.get("kategori") ?? undefined;
  const urlQ = params.get("q") ?? "";
  const page = Math.max(1, Number(params.get("hal")) || 1);
  const [search, setSearch] = useState(urlQ);
  const [sheetOpen, setSheetOpen] = useState(false);
  const q = useDebounced(search.trim(), 300);
  const { data, isLoading, isError } = useProducts(branchId, category, q, page);

  const setFilters = useCallback(
    (next: { kategori?: string | null; q?: string; hal?: number }) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          const put = (key: string, value: string | null | undefined) => (value ? out.set(key, value) : out.delete(key));
          if ("kategori" in next) put("kategori", next.kategori);
          if ("q" in next) put("q", next.q);
          if ("hal" in next) put("hal", next.hal && next.hal > 1 ? String(next.hal) : null);
          return out;
        },
        { replace: true },
      ),
    [setParams],
  );
  const setCategory = (c: string | undefined) => setFilters({ kategori: c ?? null, hal: 1 });
  const setPage = (n: number) => setFilters({ hal: n });

  // A new search starts at page 1. Compared with the URL so returning to the page does not reset it.
  useEffect(() => {
    if (q !== urlQ) setFilters({ q, hal: 1 });
  }, [q, urlQ, setFilters]);

  // Back from a product page: return to where the shopper was in the grid.
  const scrollKey = `2m.catalog-scroll:${location.key}`;
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !data) return;
    restored.current = true;
    let y: string | null = null;
    try {
      y = sessionStorage.getItem(scrollKey);
    } catch {
      // storage blocked: start at the top
    }
    if (y) window.scrollTo({ top: Number(y) });
  }, [data, scrollKey]);
  useEffect(
    () => () => {
      try {
        sessionStorage.setItem(scrollKey, String(window.scrollY));
      } catch {
        // storage blocked: nothing to restore later
      }
    },
    [scrollKey],
  );
  const fail = (e: unknown) => toast("error", errorMessage(e));
  const sync = useCartSync(branchId, fail);
  const branch = useBranches().data?.find((b) => b.id === branchId);
  const cart = useCart(branchId, !!user).data;
  const qtyInCart = new Map(cart?.items.map((i) => [i.product_id, i.qty]));
  const productsRef = useRef<HTMLDivElement>(null);
  const browsing = !category && !search.trim();
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  function addToCart(p: Product) {
    if (!user) {
      navigate("/login", { state: { from: location.pathname } });
      return;
    }
    sync.add(p);
    toast("success", `${p.name} ditambahkan`);
  }

  function changeQty(p: Product, qty: number) {
    sync.setQty(p.id, qty);
  }

  return (
    <main className="app-main gap-4 md:gap-8">
      {branch && browsing && (
        <SignPanel className="animate-rise">
          <div className="flex items-end justify-between gap-8 p-5 sm:px-8 sm:pb-8 sm:pt-7 lg:px-12 lg:pb-10 lg:pt-9">
            <div className="min-w-0 max-w-xl">
              <h1 className="t-display">Sembako harian, diantar ke rumah</h1>
              <p className="mt-3 text-rail-muted">Jangkauan {(branch.service_radius_m / 1000).toFixed(1)} km dari toko</p>
              <button
                type="button"
                onClick={() => productsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className="btn btn-invert group mt-5 sm:mt-7"
              >
                Mulai belanja
                <IconArrowRight className="transition-transform duration-200 ease-settle group-hover:translate-x-0.5" />
              </button>
            </div>
            {data && <Shelf products={data.products} />}
          </div>
        </SignPanel>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-7">
        <aside className="sticky top-[calc(4.375rem+env(safe-area-inset-top))] z-10 -mx-4 flex min-w-0 flex-col gap-3 bg-background/95 px-4 py-3 backdrop-blur-md lg:top-[5.25rem] lg:mx-0 lg:max-h-[calc(100dvh-6.25rem)] lg:gap-4 lg:self-start lg:overflow-y-auto lg:rounded-xl lg:bg-surface lg:p-3 lg:shadow lg:backdrop-blur-none">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg text-muted-foreground" />
              <input
                id={CATALOG_SEARCH_ID}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari produk…"
                className="field rounded-full pl-10 lg:border-transparent lg:bg-background"
                aria-label="Cari produk"
              />
            </div>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              aria-label={category ? `Kategori: ${category}` : "Pilih kategori"}
              data-active={category ? true : undefined}
              className="chip max-w-[45%] capitalize md:hidden"
            >
              <IconFilter className="shrink-0 text-base" />
              <span className="truncate">{category ?? "Kategori"}</span>
            </button>
          </div>
          <section aria-labelledby="categories-heading" className="hidden flex-col gap-2 md:flex">
            <h2 id="categories-heading" className="t-label sr-only px-2 lg:not-sr-only">
              Kategori
            </h2>
            <ul className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 py-1 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:p-0">
              {[undefined, ...(data?.categories ?? [])].map((c) => (
                <li key={c ?? "all"} className="shrink-0 snap-start">
                  <button
                    type="button"
                    onClick={() => setCategory(c)}
                    aria-pressed={category === c}
                    className={cn("cat-item capitalize", category !== c && "max-lg:bg-surface max-lg:shadow-sm")}
                  >
                    <CategoryChip category={c} />
                    {c ?? "Semua"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {sheetOpen && (
            <CategorySheet
              categories={data?.categories ?? []}
              value={category}
              onPick={setCategory}
              onClose={closeSheet}
            />
          )}
        </aside>

        <div className="flex min-w-0 flex-col gap-6">
          <section aria-labelledby="products-heading" className="flex flex-col gap-4">
            <div className="section-head scroll-mt-40 lg:scroll-mt-24" ref={productsRef}>
              <h2 id="products-heading" className={cn("t-title text-xl", category && "capitalize")}>
                {category ?? (q ? `Hasil untuk "${q}"` : "Semua produk")}
              </h2>
              {data && <span className="t-label tabular-nums">Halaman {page}</span>}
            </div>
            {isLoading && (
              <div className={PRODUCT_GRID} aria-busy="true" aria-label="Memuat">
                {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <div key={n} className="skeleton h-72 rounded-xl" />
                ))}
              </div>
            )}
            {isError && <ErrorCard message="Gagal memuat produk." />}
            {data && data.products.length === 0 && <EmptyState icon={<IconSearch />} title="Produk tidak ditemukan." />}
            {data && data.products.length > 0 && (
              <ul className={PRODUCT_GRID}>
                {data.products.map((p, i) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    href={`/b/${branchId}/p/${p.id}`}
                    index={i}
                    qty={qtyInCart.get(p.id) ?? 0}
                    cap={qtyCap(cart, { product_id: p.id, weight_kg: p.weight_kg, sellable_qty: p.sellable_qty })}
                    onAdd={() => addToCart(p)}
                    onSetQty={(qty) => changeQty(p, qty)}
                    onClamp={() =>
                      toast("error", capMessage(cart, p.name, qtyCap(cart, { product_id: p.id, weight_kg: p.weight_kg, sellable_qty: p.sellable_qty })))
                    }
                  />
                ))}
              </ul>
            )}
          </section>

          {data && (page > 1 || data.has_more) && (
            <div className="flex items-center justify-between gap-3 text-sm">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="btn btn-secondary">
                Sebelumnya
              </button>
              <span className="t-label tabular-nums">Halaman {page}</span>
              <button disabled={!data.has_more} onClick={() => setPage(page + 1)} className="btn btn-secondary">
                Berikutnya
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
