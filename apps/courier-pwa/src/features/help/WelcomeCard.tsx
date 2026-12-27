import { useState } from "react";
import { Link } from "react-router-dom";

const SEEN_KEY = "2m.courier_guide_seen";

export const markGuideSeen = () => localStorage.setItem(SEEN_KEY, "1");

/** First use only. The full guide stays behind the question mark on Beranda and in Profil. */
export function WelcomeCard() {
  const [open, setOpen] = useState(() => localStorage.getItem(SEEN_KEY) === null);
  if (!open) return null;

  const close = () => {
    markGuideSeen();
    setOpen(false);
  };

  return (
    <section aria-labelledby="welcome-heading" className="card animate-rise">
      <h2 id="welcome-heading" className="t-title">
        Baru mulai? Begini caranya
      </h2>
      <ol className="steps mt-3">
        <li>
          Tekan <b>Mulai bekerja</b>, lalu <b>Ambil order</b>.
        </li>
        <li>Siapkan dan foto semua barang di toko, lalu antar.</li>
        <li>Foto bukti di alamat. Upah masuk ke saldo.</li>
      </ol>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link to="/bantuan" className="btn btn-soft">
          Lihat panduan
        </Link>
        <button type="button" onClick={close} className="btn btn-secondary">
          Tutup
        </button>
      </div>
    </section>
  );
}
