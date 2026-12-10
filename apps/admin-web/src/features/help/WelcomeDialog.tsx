import { useState } from "react";
import { Dialog } from "../../components/Dialog";

const SEEN_KEY = "2m.admin_guide_seen";

export const markGuideSeen = () => localStorage.setItem(SEEN_KEY, "1");

/** Shown once per browser, right after the first sign-in. The guide stays in the header afterwards. */
export function WelcomeDialog({ onOpenGuide }: { onOpenGuide: () => void }) {
  const [open, setOpen] = useState(() => localStorage.getItem(SEEN_KEY) === null);
  if (!open) return null;

  const close = () => {
    markGuideSeen();
    setOpen(false);
  };

  return (
    <Dialog title="Selamat datang di admin 2M">
      <ol className="steps">
        <li>
          Pesanan yang sudah dibayar masuk ke <b>Tracking</b>. Tekan <b>Terima</b> agar kurir bisa mengambilnya.
        </li>
        <li>Kurir menyiapkan barang di toko, lalu mengantar. Posisinya terlihat di peta.</li>
        <li>
          Saat kurir menarik upah tunai, catat di <b>Saldo</b>.
        </li>
      </ol>
      <p className="t-label">Panduan lengkap selalu ada di tombol Bantuan, kanan atas.</p>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-secondary" onClick={close}>
          Tutup
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            close();
            onOpenGuide();
          }}
        >
          Buka panduan
        </button>
      </div>
    </Dialog>
  );
}
