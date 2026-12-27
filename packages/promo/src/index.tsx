import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { Glyph2M } from "@2m/brand";
import type { PromoBackground, PromoBanner, PromoFrame, PromoPhoto } from "@2m/shared";
import { fillOf, inkOf, isDark } from "./look";
import "./promo.css";

export { categoryTone, discountPercent, dragFocal, fillOf, inkOf, isDark, luminance } from "./look";
export type { Box } from "./look";

export type PromoDevice = "desktop" | "phone";

/**
 * Banner width over height. 2:1 is also what Shopee asks its sellers for, so a poster made for it fits here. Phones get
 * a little more height: a label, a two-line title, a line of text and the button have to fit there.
 * `wide` is the desktop banner with no product column beside it.
 */
export const BANNER_RATIO = { desktop: 2, wide: 2.72, phone: 1.6 } as const;

export const DEFAULT_FRAME: PromoFrame = { fit: "cover", x: 50, y: 50, zoom: 1 };

/** A photo in its frame: focal point, zoom, and what fills the space around it. */
export function PromoPicture({
  src,
  frame,
  background,
  className = "",
  eager = false,
  imgRef,
  children,
}: {
  src: string;
  frame: PromoFrame;
  background: PromoBackground;
  className?: string;
  eager?: boolean;
  imgRef?: Ref<HTMLImageElement>;
  children?: ReactNode;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const style = {
    "--promo-x": `${frame.x}%`,
    "--promo-y": `${frame.y}%`,
    "--promo-zoom": frame.zoom,
    backgroundColor: fillOf(background),
  } as CSSProperties;
  return (
    <span className={`promo-picture ${className}`} data-fit={frame.fit} style={style}>
      {failed !== src && (
        <>
          {background === "blur" && <img src={src} alt="" aria-hidden="true" className="promo-picture-blur" />}
          <img
            ref={imgRef}
            src={src}
            alt=""
            draggable={false}
            loading={eager ? "eager" : "lazy"}
            // React 18 passes this one through only in lower case.
            {...(eager ? { fetchpriority: "high" } : {})}
            decoding="async"
            className="promo-picture-img"
            onError={() => setFailed(src)}
          />
        </>
      )}
      {children}
    </span>
  );
}

const FIT_STEPS = [1, 0.9, 0.8, 0.72, 0.65];

// Shrinks the title in steps until the whole text block fits the banner, whatever the admin wrote.
function useFit(key: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const room = el.getBoundingClientRect().height * 0.92;
      for (const step of FIT_STEPS) {
        el.style.setProperty("--promo-fit", String(step));
        const [first, last] = [el.firstElementChild, el.lastElementChild];
        if (!first || !last || last.getBoundingClientRect().bottom - first.getBoundingClientRect().top <= room) return;
      }
    };
    fit();
    // The size changes with the window; the letters are wider or narrower once the web font has arrived.
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    let stale = false;
    void document.fonts?.ready.then(() => !stale && fit());
    return () => {
      stale = true;
      observer.disconnect();
    };
  }, [key]);
  return ref;
}

export interface BannerActionProps {
  className: string;
  // Empty when the admin left out the button's text: the whole banner is still the link, named by its title
  children: string;
  "aria-label"?: string;
}

/**
 * One event banner, the same in the shop and in the admin's preview. The caller sets the width; the height follows
 * from the ratio. `renderAction` draws the button or link, whose hit area is the whole banner.
 */
export function PromoBannerView({
  banner: b,
  device,
  wide = false,
  eager = false,
  titleAs: Title = "p",
  renderAction,
  imgRef,
  className = "",
}: {
  banner: Omit<PromoBanner, "id">;
  device: PromoDevice;
  wide?: boolean;
  eager?: boolean;
  titleAs?: "h1" | "h2" | "p";
  renderAction?: (props: BannerActionProps) => ReactNode;
  imgRef?: Ref<HTMLImageElement>;
  className?: string;
}) {
  const src = device === "phone" ? (b.phone_image_url ?? b.image_url) : b.image_url;
  const { style: s } = b;
  const overPhoto = b.layout === "photo" && src !== null;
  // Beside a photo the text always has a side; centre is for text over a photo or on its own.
  const textX = b.layout === "split" && src && s.text_x === "center" ? "left" : s.text_x;
  const fitRef = useFit([device, wide, b.layout, src, s.title_size, textX, b.badge, b.title, b.body, b.cta_label, b.link_type].join("|"));
  const ink = inkOf(s, overPhoto);
  const button = b.layout !== "poster" && b.cta_label !== "";
  const action =
    b.link_type !== "none" && renderAction
      ? renderAction(
          button
            ? { className: `btn ${ink === "light" ? "btn-invert" : "btn-primary"} ${device === "phone" ? "btn-sm" : ""} promo-hit`, children: b.cta_label }
            : { className: "promo-hit promo-hit-bare", children: "", "aria-label": b.title },
        )
      : null;
  return (
    <div
      className={`promo-banner theme-light ${className}`}
      data-layout={b.layout}
      data-device={device}
      data-ink={ink}
      data-x={textX}
      data-y={s.text_y}
      data-size={s.title_size}
      data-photo={src ? "" : undefined}
      style={
        {
          aspectRatio: String(BANNER_RATIO[device === "phone" ? "phone" : wide ? "wide" : "desktop"]),
          "--promo-shade": s.shade / 100,
          backgroundColor: fillOf(s.background),
        } as CSSProperties
      }
    >
      {src && <PromoPicture src={src} frame={s[device]} background={s.background} eager={eager} imgRef={imgRef} className="promo-banner-photo" />}
      {!src && b.layout === "split" && <Glyph2M className="promo-banner-mark" />}
      {overPhoto && <span aria-hidden="true" className="promo-banner-shade" />}
      {b.layout === "poster" ? (
        (action ?? <Title className="promo-sr">{b.title}</Title>)
      ) : (
        <div ref={fitRef} className="promo-banner-text">
          {b.badge && <p className="promo-banner-badge">{b.badge}</p>}
          <Title className="promo-banner-title">{b.title}</Title>
          {b.body && <p className="promo-banner-body">{b.body}</p>}
          {action}
        </div>
      )}
    </div>
  );
}

/** A product's square tile in the column: the catalogue photo on its pastel, or as the admin framed it. */
export function PromoTile({
  imageUrl,
  photo,
  tone,
  fallback,
  className = "",
  imgRef,
}: {
  // The catalogue photo
  imageUrl: string | null;
  photo: PromoPhoto | null;
  // The category's pastel, 1 to 5
  tone: number;
  // Shown when there is no photo at all: the category icon
  fallback: ReactNode;
  className?: string;
  imgRef?: Ref<HTMLImageElement>;
}) {
  const src = photo?.image_url ?? imageUrl;
  if (!src) {
    return (
      <span data-tone={tone} className={`promo-tile promo-tile-empty ${className}`}>
        {fallback}
      </span>
    );
  }
  if (!photo) {
    return (
      <span data-tone={tone} className={`promo-tile promo-tile-plain theme-light ${className}`}>
        <img ref={imgRef} src={src} alt="" loading="lazy" decoding="async" />
      </span>
    );
  }
  // White paper around a pack takes the tile's colour, as on the plain tile; on a dark colour it would swallow the pack.
  const blend = photo.frame.fit === "contain" && photo.background !== "blur" && !isDark(photo.background);
  return (
    <PromoPicture
      src={src}
      frame={photo.frame}
      background={photo.background}
      imgRef={imgRef}
      className={`promo-tile theme-light ${blend ? "promo-tile-blend" : ""} ${className}`}
    />
  );
}
