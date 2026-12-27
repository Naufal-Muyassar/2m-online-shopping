import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import type { HomePromoResponse, Product, PromoProduct } from "@2m/shared";
import { PromoTile } from "@2m/promo";
import { CategoryIcon, categoryTone } from "../../components/category";
import { IconBack, IconForward, IconPlus } from "../../components/Icons";
import { Price } from "../../components/Price";
import { cn } from "../../lib/utils";

type Shelf = NonNullable<HomePromoResponse["shelf"]>;

interface Props {
  shelf: Shelf;
  branchId: string;
  // Beside the banner, three at a time; otherwise one swipeable row under it
  column: boolean;
  qtyOf: (p: Product) => number;
  canAdd: (p: Product) => boolean;
  onAdd: (p: Product) => void;
  onShowDiscounts: () => void;
}

const PER_PAGE = 3;

function AddButton({ p, qty, disabled, onAdd, className }: { p: Product; qty: number; disabled: boolean; onAdd: () => void; className?: string }) {
  return (
    <button
      type="button"
      className={cn("icon-btn shrink-0 bg-primary-surface text-primary-pressed", className)}
      disabled={disabled}
      aria-label={qty > 0 ? `Tambah ${p.name}, sudah ${qty} di keranjang` : `Tambah ${p.name}`}
      onClick={onAdd}
    >
      <IconPlus />
      {qty > 0 && <span className="count-badge -right-0.5 -top-0.5 ring-2 ring-surface">{qty}</span>}
    </button>
  );
}

const Tile = ({ p, className }: { p: PromoProduct; className?: string }) => (
  <PromoTile imageUrl={p.image_url} photo={p.photo} tone={categoryTone(p.category)} fallback={<CategoryIcon category={p.category} />} className={className} />
);

/** The product column of the shop home: discounts, best sellers or the shop's own picks, as the admin set it. */
export function PromoShelf({ shelf, branchId, column, qtyOf, canAdd, onAdd, onShowDiscounts }: Props) {
  const [page, setPage] = useState(0);
  const [swapX, setSwapX] = useState("0px");
  const { products } = shelf;
  const pages = Math.ceil(products.length / PER_PAGE);
  const at = Math.min(page, pages - 1);
  const turn = (step: number) => {
    setSwapX(step > 0 ? "16px" : "-16px");
    setPage((at + step + pages) % pages);
  };

  const all = shelf.source === "discount" && (
    <button type="button" className="btn btn-soft btn-sm shrink-0" onClick={onShowDiscounts}>
      Lihat semua
    </button>
  );

  if (!column)
    return (
      <section aria-labelledby="promo-shelf-heading" className="flex min-w-0 flex-col gap-3">
        <div className="section-head">
          <h2 id="promo-shelf-heading" className="t-title text-xl">
            {shelf.title}
          </h2>
          {all}
        </div>
        <ul className="promo-row no-scrollbar">
          {products.map((p) => (
            <li key={p.id} className="promo-card">
              <Link to={`/b/${branchId}/p/${p.id}`} state={{ fromCatalog: true }} className="flex min-w-0 flex-1 flex-col rounded-2xl">
                <Tile p={p} />
                <span className="mt-2 line-clamp-2 min-h-[2.5rem] text-sm font-bold leading-snug">{p.name}</span>
                <span className="mt-auto pt-1.5">
                  <Price price={p.price} compareAt={p.compare_at_price} />
                </span>
              </Link>
              <AddButton p={p} qty={qtyOf(p)} disabled={!canAdd(p)} onAdd={() => onAdd(p)} className="absolute right-3 top-[5.75rem] bg-surface shadow" />
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <section aria-labelledby="promo-shelf-heading" className="promo-column">
      <div className="section-head min-h-11 pl-1.5">
        <h2 id="promo-shelf-heading" className="t-title min-w-0 truncate">
          {shelf.title}
        </h2>
        {pages > 1 && (
          <span className="flex shrink-0 gap-1">
            <button type="button" className="icon-btn size-9 text-base" aria-label="Produk sebelumnya" onClick={() => turn(-1)}>
              <IconBack />
            </button>
            <button type="button" className="icon-btn size-9 text-base" aria-label="Produk berikutnya" onClick={() => turn(1)}>
              <IconForward />
            </button>
          </span>
        )}
      </div>
      <ul key={at} className="swap-in grid min-h-0 flex-1 grid-rows-3 gap-1" style={{ "--swap-x": swapX } as CSSProperties}>
        {products.slice(at * PER_PAGE, (at + 1) * PER_PAGE).map((p) => (
          <li key={p.id} className="flex min-h-0 items-center gap-2 rounded-2xl pr-1 transition-colors duration-150 hover:bg-primary-surface/50">
            <Link to={`/b/${branchId}/p/${p.id}`} state={{ fromCatalog: true }} className="flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-2xl p-1.5">
              <Tile p={p} className="size-[4.25rem] shrink-0 xl:size-20" />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="line-clamp-2 text-sm font-bold leading-snug">{p.name}</span>
                <Price price={p.price} compareAt={p.compare_at_price} />
              </span>
            </Link>
            <AddButton p={p} qty={qtyOf(p)} disabled={!canAdd(p)} onAdd={() => onAdd(p)} className="relative" />
          </li>
        ))}
      </ul>
      {all && <div className="flex [&>button]:w-full">{all}</div>}
    </section>
  );
}
