import { useEffect, type ReactNode } from "react";
import { ThemePicker } from "@2m/ui";
import { markGuideSeen } from "./WelcomeDialog";

type Target = "board" | "couriers" | "balance" | "refunds" | "messages" | "config";

interface Topic {
  title: string;
  steps: ReactNode[];
  action: { tab: Target; label: string };
}

const TOPICS: Topic[] = [
  {
    title: "Terima pesanan",
    steps: [
      <>Buka <b>Tracking</b>. Pesanan yang sudah dibayar ada di tab <b>Baru</b>.</>,
      <>Pilih pesanan, periksa barang dan area tujuannya, lalu tekan <b>Terima</b>. Kurir yang siap langsung melihatnya.</>,
      <>Belum ada kurir yang mengambil? Tekan <b>Tugaskan manual</b> dan pilih kurir.</>,
      <>Kartu berwarna merah berarti pesanan terlalu lama di status itu. Dahulukan.</>,
    ],
    action: { tab: "board", label: "Buka Tracking" },
  },
  {
    title: "Siapkan barang (picking)",
    steps: [
      <>Kurir yang mengambil pesanan menyiapkan barang di toko dan menandainya satu per satu di aplikasi kurir.</>,
      <>Kurir baru bisa berangkat setelah semua barang lengkap dan difoto. Fotonya tampil di panel pesanan di <b>Tracking</b>, bersama foto bukti di alamat.</>,
      <>Ada barang yang kosong? Tekan <b>Lepas kurir</b>, lalu <b>Batalkan order</b> dengan alasan stok habis. Refund penuh dibuat otomatis.</>,
      <>Perbarui stok di <b>Config</b>, tab <b>Produk</b>, supaya barang itu tidak terjual lagi.</>,
    ],
    action: { tab: "config", label: "Buka Config" },
  },
  {
    title: "Kelola kurir",
    steps: [
      <>Buka <b>Kurir</b>, tekan <b>Tambah kurir</b>, isi data dan password awal. Kurir masuk dengan nomor HP-nya.</>,
      <>Kolom status dan ping terakhir menunjukkan kurir yang siap, mengantar, atau offline.</>,
      <>Setelah gagal kirim, periksa barang yang dibawa pulang, lalu tekan <b>Konfirmasi barang kembali</b>.</>,
      <><b>Riwayat lepas</b> menampilkan pesanan yang dilepas kurir beserta alasannya.</>,
    ],
    action: { tab: "couriers", label: "Buka Kurir" },
  },
  {
    title: "Catat penarikan",
    steps: [
      <>Serahkan uang tunai ke kurir lebih dulu. Penarikan yang sudah dicatat tidak bisa dibatalkan.</>,
      <>Buka <b>Saldo</b>, tekan <b>Catat penarikan</b> di baris kurir, lalu isi jumlahnya.</>,
      <>Slip PDF terunduh otomatis. Cetak, minta tanda tangan kurir dan admin, lalu simpan.</>,
    ],
    action: { tab: "balance", label: "Buka Saldo" },
  },
  {
    title: "Proses refund",
    steps: [
      <>Refund dibuat otomatis saat pesanan yang sudah dibayar dibatalkan atau gagal dikirim.</>,
      <>Tunggu pelanggan mengisi rekening sampai statusnya <b>Siap ditransfer</b>.</>,
      <>Transfer dananya, lalu tekan <b>Bayar &amp; unggah bukti</b>. Pelanggan melihat bukti itu di halaman pesanannya.</>,
      <>Pakai <b>Refund manual</b> hanya untuk kasus lain, misalnya retur barang rusak yang Anda setujui.</>,
    ],
    action: { tab: "refunds", label: "Buka Refund" },
  },
  {
    title: "Pasang banner promo",
    steps: [
      <>Buka <b>Config</b>, tab <b>Promo</b>, tekan <b>Tambah banner</b>, lalu pilih gayanya: <b>Foto penuh</b>, <b>Foto + teks</b>, atau <b>Poster jadi</b> bila tulisan sudah ada di gambar.</>,
      <>Unggah foto, geser langsung di pratinjau komputer dan HP, atur zoom. Foto produk berlatar putih bisa dibersihkan dengan <b>Hapus latar putih</b>.</>,
      <>Isi tujuan saat banner ditekan dan tanggalnya, lalu <b>Simpan</b>. Banner berhenti tampil sendiri setelah tanggal selesai.</>,
      <>Di <b>Kolom produk</b>, pilih produk diskon, terlaris, atau pilihan sendiri. Harga coret diisi di tab <b>Produk</b>, tombol <b>Ubah</b>, kolom <b>Harga sebelum diskon</b>.</>,
    ],
    action: { tab: "config", label: "Buka Config" },
  },
  {
    title: "Balas pesan",
    steps: [
      <>Buka <b>Pesan</b>. Pesan pelanggan dan kurir ada di tab terpisah.</>,
      <>Pelanggan bisa melampirkan foto, misalnya untuk barang yang rusak.</>,
      <>Chat tentang satu pesanan juga bisa dibuka dari panel pesanan di <b>Tracking</b>.</>,
    ],
    action: { tab: "messages", label: "Buka Pesan" },
  },
];

export function HelpPage({ onOpen }: { onOpen: (tab: Target) => void }) {
  useEffect(markGuideSeen, []);

  return (
    <div className="flex flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-col gap-2">
        <h1 className="t-headline">Panduan admin</h1>
        <p className="text-muted-foreground">
          Pekerjaan harian di cabang. Menerima pesanan, menugaskan kurir, dan mencatat penarikan hanya bisa dilakukan admin cabang.
        </p>
      </div>
      {/* From sm up the header has the switch; on a phone it has no room left. */}
      <section aria-labelledby="theme-heading" className="card flex flex-col gap-3 sm:hidden">
        <h2 id="theme-heading" className="t-title">
          Tampilan
        </h2>
        <ThemePicker />
      </section>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {TOPICS.map((t) => (
          <section key={t.title} aria-label={t.title} className="card md:p-6">
            <div className="section-head">
              <h2 className="t-title">{t.title}</h2>
              <button type="button" className="btn btn-soft btn-sm shrink-0" onClick={() => onOpen(t.action.tab)}>
                {t.action.label}
              </button>
            </div>
            <ol className="steps mt-4">
              {t.steps.map((step, n) => (
                <li key={n}>{step}</li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
