import { useState } from "react";
import { Link } from "react-router-dom";
import { IconClose, IconHelp } from "../../components/Icons";

const SEEN_KEY = "2m.guide_seen";

export const markGuideSeen = () => localStorage.setItem(SEEN_KEY, "1");

/** First visit only: says how shopping works here. Closing it or opening the guide hides it for good. */
export function WelcomeCard() {
  const [open, setOpen] = useState(() => localStorage.getItem(SEEN_KEY) === null);
  if (!open) return null;

  const close = () => {
    markGuideSeen();
    setOpen(false);
  };

  return (
    <section aria-labelledby="welcome-heading" className="card flex animate-rise items-start gap-3">
      <span className="ichip size-11" data-tone="5">
        <IconHelp />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="welcome-heading" className="t-title">
          Baru pertama kali belanja di 2M?
        </h2>
        <p className="mt-1.5 text-muted-foreground">
          Pilih cabang, isi keranjang, lalu bayar di aplikasi. Kurir mengantar dan Anda bisa melacaknya di peta.
        </p>
        <Link to="/bantuan" className="btn btn-soft btn-sm mt-3">
          Lihat panduan
        </Link>
      </div>
      <button type="button" onClick={close} aria-label="Tutup" className="icon-btn shrink-0">
        <IconClose />
      </button>
    </section>
  );
}
