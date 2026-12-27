import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { FaArrowLeft } from "react-icons/fa";
import { markGuideSeen } from "./WelcomeCard";

const TOPICS: { title: string; steps: ReactNode[] }[] = [
  {
    title: "Ambil order",
    steps: [
      <>Izinkan akses lokasi, lalu tekan <b>Mulai bekerja</b> di Beranda.</>,
      <>Periksa jarak, jumlah item, dan berat, lalu tekan <b>Ambil order</b>.</>,
      <>Tidak bisa melanjutkan? Tekan <b>Lepas order</b> sebelum berangkat dan tulis alasannya.</>,
    ],
  },
  {
    title: "Siapkan dan antar",
    steps: [
      <>Ketuk setiap barang yang sudah Anda ambil di toko. Semua harus lengkap sebelum <b>Mulai antar</b>.</>,
      <>Tekan <b>Mulai antar</b>, foto semua barang dalam satu bingkai, lalu kirim. Pelanggan dan admin melihat foto ini.</>,
      <>Ada barang yang kosong? Hubungi admin lewat <b>Chat</b>.</>,
      <>Tekan <b>Buka di Google Maps</b> untuk rute. Kembali ke aplikasi ini sesekali dan jaga layar menyala agar lokasi terkirim.</>,
    ],
  },
  {
    title: "Selesaikan pesanan",
    steps: [
      <>Tekan <b>Selesai</b> saat sudah di alamat, ambil foto bukti, lalu kirim.</>,
      <>Penerima tidak ada? Telepon atau chat dulu. Bila tetap gagal, tekan <b>Gagal kirim</b>, pilih alasan, dan kirim foto.</>,
      <>Setelah gagal kirim, bawa barang kembali ke cabang dan tunggu konfirmasi admin.</>,
    ],
  },
  {
    title: "Tarik saldo",
    steps: [
      <>Lihat upah Anda di <b>Saldo keuntungan</b>.</>,
      <>Ambil tunai di toko. Admin mencatat penarikan dan slipnya muncul di riwayat saldo.</>,
    ],
  },
];

export function HelpPage() {
  useEffect(markGuideSeen, []);

  return (
    <>
      <header className="app-header">
        <Link to="/" aria-label="Kembali" className="icon-btn">
          <FaArrowLeft aria-hidden="true" />
        </Link>
        <h1 className="t-title">Panduan kurir</h1>
      </header>
      <main className="app-main pb-8">
        {TOPICS.map((t) => (
          <section key={t.title} aria-label={t.title} className="card">
            <div className="section-head">
              <h2 className="t-title">{t.title}</h2>
            </div>
            <ol className="steps mt-3.5">
              {t.steps.map((step, n) => (
                <li key={n}>{step}</li>
              ))}
            </ol>
          </section>
        ))}
        <Link to="/chat/admin" className="btn btn-primary btn-lg btn-block">
          Chat admin
        </Link>
      </main>
    </>
  );
}
