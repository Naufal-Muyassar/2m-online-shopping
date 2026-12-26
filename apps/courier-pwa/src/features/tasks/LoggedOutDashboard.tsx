import { useRef, useState, type PointerEvent } from "react";
import { useNavigate } from "react-router-dom";
import { FaArrowRight } from "react-icons/fa";
import { BrandLockup, SignPanel } from "@2m/brand";
import { GLYPH_2M } from "@2m/brand/logo";

// The app icon's motorbike, drawn large: the delivery box carries the sign's four red squares.
function DeliveryArt() {
  return (
    <svg viewBox="0 0 300 210" className="w-full max-w-xs" aria-hidden="true" focusable="false">
      <ellipse cx="152" cy="194" rx="128" ry="9" fill="hsl(var(--primary) / 0.14)" />
      <path d="M10 104h34M2 126h26M20 148h16" stroke="hsl(var(--primary) / 0.35)" strokeWidth="6" strokeLinecap="round" />
      <rect x="56" y="34" width="92" height="78" rx="14" fill="hsl(var(--rail))" />
      <path d="M61 46a9 9 0 0 1 9-9h64a9 9 0 0 1 9 9v13H61z" fill="hsl(var(--surface))" />
      <path d="M75 44h8v8h-8zM90 44h8v8h-8zM105 44h8v8h-8zM120 44h8v8h-8z" fill="hsl(var(--brand-red))" />
      <path fill="hsl(var(--rail-foreground))" fillRule="evenodd" transform="translate(59.8 41.5) scale(.0835)" d={GLYPH_2M} />
      <path d="M66 122h98c10 0 17-8 21-20l11-46h20l-12 58c9 3 19 9 25 19l6 13H52c0-14 5-24 14-24z" fill="hsl(var(--primary))" />
      <path d="M84 122h66" stroke="hsl(var(--foreground))" strokeWidth="13" strokeLinecap="round" />
      <path d="M183 52h38" stroke="hsl(var(--foreground))" strokeWidth="8" strokeLinecap="round" />
      <circle cx="213" cy="70" r="8" fill="hsl(var(--tone-5))" />
      <circle cx="90" cy="164" r="27" fill="hsl(var(--foreground))" />
      <circle cx="90" cy="164" r="11" fill="hsl(var(--surface))" />
      <circle cx="220" cy="164" r="27" fill="hsl(var(--foreground))" />
      <circle cx="220" cy="164" r="11" fill="hsl(var(--surface))" />
    </svg>
  );
}

const TRACK_PADDING = 12;

function SlideToLogin() {
  const navigate = useNavigate();
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLButtonElement>(null);
  const startX = useRef<number | null>(null);
  const dragged = useRef(false);
  const [offset, setOffset] = useState(0);

  const maxOffset = () => (trackRef.current?.clientWidth ?? 0) - (thumbRef.current?.offsetWidth ?? 0) - TRACK_PADDING;

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    startX.current = e.clientX;
    dragged.current = false;
  };

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (startX.current === null) return;
    const moved = e.clientX - startX.current;
    if (Math.abs(moved) > 5) dragged.current = true;
    setOffset(Math.min(Math.max(moved, 0), maxOffset()));
  };

  const onPointerUp = () => {
    startX.current = null;
    if (!dragged.current) return;
    if (offset >= maxOffset() * 0.6) navigate("/login");
    else setOffset(0);
  };

  return (
    <div ref={trackRef} className="relative flex h-16 items-center rounded-full bg-rail-foreground p-1.5">
      <span className="absolute right-6 flex items-center gap-2 text-sm font-bold text-primary-pressed">
        Geser <FaArrowRight aria-hidden="true" />
      </span>
      <button
        ref={thumbRef}
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClick={() => {
          if (!dragged.current) navigate("/login");
        }}
        style={{ transform: `translateX(${offset}px)` }}
        className="relative h-full touch-none rounded-full bg-primary px-8 font-extrabold text-primary-foreground"
      >
        Masuk
      </button>
    </div>
  );
}

export function LoggedOutDashboard() {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex flex-1 flex-col gap-6 px-5 pb-6 pt-[calc(1.25rem+env(safe-area-inset-top))]">
        <BrandLockup name="2M Kurir" hint="Aplikasi kurir 2M Sembako" />
        <div className="flex flex-1 items-center justify-center">
          <DeliveryArt />
        </div>
      </div>
      <main className="px-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]">
        <SignPanel className="animate-rise">
          <div className="flex flex-col gap-6 px-5 pb-5 pt-6">
            <div>
              <h1 className="t-display">Antar cepat, aman, dan tepat waktu</h1>
              <p className="mt-3 text-rail-muted">Masuk ke akun kurir untuk melihat order dan mulai bekerja.</p>
            </div>
            <SlideToLogin />
          </div>
        </SignPanel>
      </main>
    </div>
  );
}
