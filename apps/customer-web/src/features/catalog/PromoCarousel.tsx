import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { PromoBanner } from "@2m/shared";
import { PromoBannerView, type BannerActionProps, type PromoDevice } from "@2m/promo";
import { IconBack, IconForward, IconPause, IconPlay } from "../../components/Icons";
import { useMedia } from "../../lib/media";

const SLIDE_MS = 7_000;

// Distance between two slides: on a phone the next one peeks in, so it is less than the track's width.
const stepOf = (track: HTMLElement): number => {
  const [a, b] = track.children as unknown as [HTMLElement, HTMLElement | undefined];
  return b ? b.offsetLeft - a.offsetLeft : track.clientWidth;
};

/**
 * The event banners as one swipeable track (native scroll snap: 1:1 tracking and momentum). They turn by themselves
 * only with a mouse, never on touch or with reduced motion; hovering or focusing holds them, and the first arrow,
 * dot or swipe ends it.
 */
export function PromoCarousel({
  banners,
  device,
  wide,
  renderAction,
}: {
  banners: PromoBanner[];
  device: PromoDevice;
  wide: boolean;
  renderAction: (banner: PromoBanner, props: BannerActionProps) => ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const count = banners.length;
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const mouse = useMedia("(hover: hover) and (pointer: fine)");
  const canTurn = count > 1 && mouse && !reduced;
  const [playing, setPlaying] = useState(true);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setIndex(Math.min(el.children.length - 1, Math.round(el.scrollLeft / Math.max(1, stepOf(el))))));
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
    };
  }, []);

  const go = useCallback(
    (to: number) => {
      const el = track.current;
      if (el) el.scrollTo({ left: ((to + count) % count) * stepOf(el), behavior: reduced ? "auto" : "smooth" });
    },
    [count, reduced],
  );

  useEffect(() => {
    if (!canTurn || !playing || held) return;
    const timer = window.setTimeout(() => {
      if (!document.hidden) go(index + 1);
    }, SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [canTurn, playing, held, index, go]);

  const pick = (to: number) => {
    setPlaying(false);
    go(to);
  };

  return (
    <section
      className="promo-carousel"
      aria-roledescription="carousel"
      aria-label="Promo toko"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div ref={track} className="promo-track" onTouchStart={() => setPlaying(false)}>
        {banners.map((b, i) => (
          <div key={b.id} className="promo-slide" role="group" aria-roledescription="slide" aria-label={`${i + 1} dari ${count}`}>
            <PromoBannerView
              banner={b}
              device={device}
              wide={wide}
              eager={i === 0}
              titleAs={i === 0 ? "h1" : "h2"}
              renderAction={(props) => renderAction(b, props)}
            />
          </div>
        ))}
      </div>
      {count > 1 && (
        <div className="promo-controls">
          <button type="button" className="promo-control max-sm:hidden" aria-label="Promo sebelumnya" onClick={() => pick(index - 1)}>
            <IconBack />
          </button>
          <span className="flex items-center">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                className="promo-dot"
                aria-label={`Promo ${i + 1}: ${b.title}`}
                aria-current={i === index}
                onClick={() => pick(i)}
              />
            ))}
          </span>
          <button type="button" className="promo-control max-sm:hidden" aria-label="Promo berikutnya" onClick={() => pick(index + 1)}>
            <IconForward />
          </button>
          {canTurn && (
            <button
              type="button"
              className="promo-control"
              aria-label={playing ? "Hentikan pergantian otomatis" : "Putar otomatis"}
              onClick={() => setPlaying((p) => !p)}
            >
              {playing ? <IconPause /> : <IconPlay />}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
