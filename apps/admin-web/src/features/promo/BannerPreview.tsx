import type { Ref } from "react";
import type { PromoBanner } from "@2m/shared";
import { BANNER_RATIO, PromoBannerView, type PromoDevice } from "@2m/promo";
import { IconChevronRight } from "../../components/Icons";
import { Scaled } from "./controls";

// The banner's width in the shop at 1440 and at 375 wide. Without a product column it runs the full width.
const WIDTHS = { desktop: 760, wide: 1088, phone: 343 } as const;

/** The banner exactly as the shop draws it, scaled to the space it gets here. */
export function BannerPreview({
  banner,
  device,
  wide,
  imgRef,
}: {
  banner: Omit<PromoBanner, "id">;
  device: PromoDevice;
  // No product column beside it
  wide: boolean;
  imgRef?: Ref<HTMLImageElement>;
}) {
  const shape = device === "desktop" && wide ? "wide" : device;
  const width = WIDTHS[shape];
  return (
    <Scaled width={width} height={width / BANNER_RATIO[shape]}>
      <PromoBannerView
        banner={banner}
        device={device}
        wide={wide}
        eager
        imgRef={imgRef}
        renderAction={({ children, className }) => (
          <span className={className}>
            {children}
            {children && <IconChevronRight />}
          </span>
        )}
      />
    </Scaled>
  );
}
