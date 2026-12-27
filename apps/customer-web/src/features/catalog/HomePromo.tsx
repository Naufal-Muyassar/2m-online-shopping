import { Link } from "react-router-dom";
import type { Branch, Product, PromoBanner } from "@2m/shared";
import { BANNER_RATIO, DEFAULT_FRAME } from "@2m/promo";
import { IconArrowRight } from "../../components/Icons";
import { useMedia } from "../../lib/media";
import { useHomePromo } from "../../lib/queries";
import { cn } from "../../lib/utils";
import { PromoCarousel } from "./PromoCarousel";
import { PromoShelf } from "./PromoShelf";

// What the shop shows until the admin sets a banner, and between two events.
const welcome = (branch: Branch): PromoBanner => ({
  id: "welcome",
  layout: "split",
  badge: "",
  title: "Sembako harian, diantar ke rumah",
  body: `Jangkauan ${(branch.service_radius_m / 1000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} km dari toko`,
  cta_label: "Mulai belanja",
  link_type: "products",
  link_value: null,
  image_url: null,
  phone_image_url: null,
  style: {
    background: "logo",
    text_color: "auto",
    text_x: "left",
    text_y: "middle",
    title_size: "m",
    shade: 0,
    desktop: DEFAULT_FRAME,
    phone: DEFAULT_FRAME,
  },
});

/** The top of the shop: event banners and the product column, both set by the branch's admin. */
export function HomePromo({
  branch,
  onProducts,
  onCategory,
  onDiscounts,
  qtyOf,
  canAdd,
  onAdd,
}: {
  branch: Branch;
  onProducts: () => void;
  onCategory: (category: string) => void;
  onDiscounts: () => void;
  qtyOf: (p: Product) => number;
  canAdd: (p: Product) => boolean;
  onAdd: (p: Product) => void;
}) {
  const { data, isPending } = useHomePromo(branch.id);
  const phone = !useMedia("(min-width: 640px)");
  const column = useMedia("(min-width: 1024px)");
  const device = phone ? "phone" : "desktop";

  // The same boxes the content will fill, so nothing below moves when it arrives.
  if (isPending)
    return (
      <div className="promo-home" data-column="" aria-busy="true" aria-label="Memuat">
        <div className="skeleton rounded-2xl" style={{ aspectRatio: BANNER_RATIO[device] }} />
        <div className="skeleton hidden rounded-2xl lg:block" />
      </div>
    );

  const banners = data?.banners.length ? data.banners : [welcome(branch)];
  const shelf = data?.shelf ?? null;

  return (
    <div className="promo-home animate-rise" data-column={shelf ? "" : undefined}>
      <PromoCarousel
        key={device}
        banners={banners}
        device={device}
        wide={!shelf && column}
        renderAction={(b, { children, className, ...props }) => {
          const content = children && (
            <>
              {children}
              <IconArrowRight className="transition-transform duration-200 ease-settle group-hover:translate-x-0.5" />
            </>
          );
          if (b.link_type === "product")
            return (
              <Link to={`/b/${branch.id}/p/${b.link_value}`} state={{ fromCatalog: true }} className={cn(className, "group")} {...props}>
                {content}
              </Link>
            );
          const open = () =>
            b.link_type === "category" ? onCategory(b.link_value!) : b.link_type === "discount" ? onDiscounts() : onProducts();
          return (
            <button type="button" className={cn(className, "group")} onClick={open} {...props}>
              {content}
            </button>
          );
        }}
      />
      {shelf && (
        <PromoShelf
          shelf={shelf}
          branchId={branch.id}
          column={column}
          qtyOf={qtyOf}
          canAdd={canAdd}
          onAdd={onAdd}
          onShowDiscounts={onDiscounts}
        />
      )}
    </div>
  );
}
