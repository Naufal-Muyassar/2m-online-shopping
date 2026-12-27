import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { IconTelegram } from "../../components/Icons";
import { rise } from "../../components/States";
import { TELEGRAM_BOT_URL } from "../../lib/links";
import { markGuideSeen } from "./WelcomeCard";

interface Topic {
  id: string;
  title: string;
  steps: ReactNode[];
  action: { to: string; label: string };
}

// Keep in step with the screens and with services/ml-api/knowledge, which the assistant answers from.
const TOPICS: Topic[] = [
  {
    id: "pesan",
    title: "Cara pesan",
    steps: [
      <>Pilih cabang yang jangkauannya mencakup alamat Anda.</>,
      <>Masuk dengan nomor HP. Belum punya akun? Tekan <b>Daftar</b>.</>,
      <>Tambahkan produk ke keranjang. Setiap cabang punya minimal belanja.</>,
      <>Buka <b>Keranjang</b>, tekan <b>Lanjut ke alamat</b>, lalu taruh pin tepat di lokasi pengantaran. Ongkir dihitung dari pin itu.</>,
    ],
    action: { to: "/", label: "Mulai belanja" },
  },
  {
    id: "bayar",
    title: "Cara bayar",
    steps: [
      <>Di halaman checkout, pilih QRIS, virtual account, atau e-wallet.</>,
      <>Periksa rincian harga, ongkir, dan total, lalu tekan <b>Bayar</b>.</>,
      <>Selesaikan pembayaran dalam 15 menit. Lewat dari itu, pesanan batal otomatis dan Anda perlu checkout ulang.</>,
      <>Tidak jadi beli? Selama belum dibayar, buka pesanannya lalu tekan <b>Batalkan pesanan</b>.</>,
      <>Semua pesanan dibayar di aplikasi. Bayar tunai ke kurir (COD) tidak tersedia.</>,
    ],
    action: { to: "/orders", label: "Lihat tagihan" },
  },
  {
    id: "lacak",
    title: "Cara lacak pesanan",
    steps: [
      <>Buka menu <b>Pesanan</b>, lalu pilih pesanan Anda. Statusnya berurutan dari pembayaran sampai selesai.</>,
      <>Saat status <b>Dalam perjalanan</b>, peta menampilkan posisi kurir dan perkiraan tiba. Foto barang yang diambil kurir di toko juga tampil di halaman pesanan.</>,
      <>Perlu memberi petunjuk arah? Tekan tombol chat kurir di halaman pesanan.</>,
      <>Setelah selesai, foto bukti pengantaran muncul di halaman pesanan dan Anda bisa memberi ulasan.</>,
    ],
    action: { to: "/orders", label: "Buka pesanan" },
  },
  {
    id: "masalah",
    title: "Kalau ada masalah",
    steps: [
      <>Barang rusak, salah, atau kurang: kirim foto dan kode pesanan ke admin lewat <b>Chat</b>, paling lambat 1×24 jam setelah pesanan selesai.</>,
      <>Ingin membatalkan pesanan yang sudah dibayar? Minta ke admin lewat <b>Chat</b>.</>,
      <>Bila ada pengembalian dana, buka pesanan itu dan isi rekening atau e-wallet tujuan. Bukti transfer muncul di halaman yang sama.</>,
    ],
    action: { to: "/chat", label: "Chat toko" },
  },
];

export function HelpPage() {
  useEffect(markGuideSeen, []);

  return (
    <main className="app-main">
      <div className="animate-rise">
        <h1 className="t-headline">Panduan belanja</h1>
        <p className="mt-2 text-muted-foreground">Dari memilih produk sampai pesanan tiba di rumah.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {TOPICS.map((t, i) => (
          <section key={t.id} id={t.id} aria-labelledby={`${t.id}-heading`} className="card animate-rise md:p-6" style={rise(i)}>
            <div className="section-head">
              <h2 id={`${t.id}-heading`} className="t-title">
                {t.title}
              </h2>
              <Link to={t.action.to} className="btn btn-soft btn-sm shrink-0">
                {t.action.label}
              </Link>
            </div>
            <ol className="steps mt-4">
              {t.steps.map((step, n) => (
                <li key={n}>{step}</li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0">
          <span className="block font-bold">Belum terjawab?</span>
          <span className="text-muted-foreground">Asisten 2M menjawab pertanyaan umum kapan saja, di sini atau di Telegram.</span>
        </p>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Link to="/asisten" className="btn btn-primary">
            Tanya asisten
          </Link>
          <a href={TELEGRAM_BOT_URL} target="_blank" rel="noreferrer" className="btn btn-secondary">
            <IconTelegram className="text-lg" /> Buka di Telegram
          </a>
        </div>
      </div>
    </main>
  );
}
