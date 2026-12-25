import axios from "axios";
import { createApiClient } from "@2m/shared";

let accessToken: string | null = null;
let onSessionLost: () => void = () => {};

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function setSessionLostHandler(fn: () => void) {
  onSessionLost = fn;
}

export const api = createApiClient({
  platform: "customer-web",
  appVersion: "0.0.0",
  getToken: () => accessToken,
  setToken: (token) => {
    accessToken = token;
    if (!token) onSessionLost();
  },
});

type Details = Record<string, unknown> | undefined;

export const OUTSIDE_COVERAGE_MESSAGE = "Lokasi pin di luar jangkauan pengantaran cabang ini.";

const MESSAGES: Record<string, (d: Details, fallback: string) => string> = {
  MAX_QTY_EXCEEDED: (d) => `Maksimal ${String(d?.max)} per produk${d?.product ? ` (${String(d.product)})` : ""}.`,
  MAX_WEIGHT_EXCEEDED: (d) => `Total berat pesanan melebihi batas ${String(d?.max)} kg.`,
  OUT_OF_STOCK: (d) => {
    const items = Array.isArray(d?.items) ? (d.items as { name?: string; available?: number }[]) : [];
    if (items.length > 0) {
      const list = items.map((i) => `${i.name ?? "Produk"} (tersedia ${i.available ?? 0})`).join(", ");
      return `Stok tidak mencukupi: ${list}. Kurangi jumlahnya atau hapus dari keranjang.`;
    }
    return `${d?.product ? String(d.product) : "Produk"} sedang habis.`;
  },
  PRODUCT_UNAVAILABLE: () => "Sebagian produk di keranjang tidak lagi dijual di cabang ini.",
  CART_EMPTY: () => "Keranjang masih kosong.",
  MIN_ORDER_NOT_MET: (d) => `Minimal belanja Rp${Number(d?.min_order ?? 0).toLocaleString("id-ID")}.`,
  OUTSIDE_COVERAGE: () => OUTSIDE_COVERAGE_MESSAGE,
  VOUCHER_UNSUPPORTED: () => "Voucher belum tersedia.",
  INVALID_CREDENTIALS: () => "No. HP/email atau password salah.",
  ACCOUNT_EXISTS: () => "No. HP atau email sudah terdaftar.",
  ADDRESS_IN_USE: () => "Alamat dipakai oleh pesanan dan tidak bisa dihapus.",
  VALIDATION_ERROR: (_d, fallback) => fallback,
  PAYMENT_INIT_FAILED: () => "Pembayaran belum bisa dimulai. Keranjang Anda aman, silakan coba lagi.",
  SIMULATION_NOT_AVAILABLE: () => "Pembayaran simulasi tidak tersedia. Pilih metode lain.",
  ORDER_NOT_CANCELLABLE: () => "Pesanan ini sudah tidak bisa dibatalkan karena statusnya sudah berubah.",
  CHECKOUT_IN_PROGRESS: () => "Pesanan Anda sedang diproses. Cek halaman Pesanan sebentar lagi.",
  IDEMPOTENCY_KEY_REUSED: () => "Permintaan checkout berubah di tengah proses. Tekan Bayar sekali lagi.",
  IDEMPOTENCY_KEY_REQUIRED: () => "Permintaan checkout tidak lengkap. Muat ulang halaman lalu coba lagi.",
  REFUND_ALREADY_COMPLETED: () => "Dana refund ini sudah dikirim, rekening tidak bisa diubah lagi.",
  REFUND_NOT_FOUND: () => "Refund tidak ditemukan. Muat ulang halaman pesanan.",
  STOCK_UNAVAILABLE: () => "Pengecekan stok sedang sibuk. Coba lagi beberapa detik lagi.",
  ORDER_NOT_DELIVERED: () => "Ulasan baru bisa dikirim setelah pesanan diterima.",
  REVIEW_EXISTS: () => "Pesanan ini sudah diberi ulasan. Muat ulang halaman untuk melihatnya.",
  AI_UNAVAILABLE: () => "Asisten sedang tidak bisa dihubungi. Coba lagi sebentar lagi, atau tanyakan langsung ke admin toko.",
  AI_TIMEOUT: () => "Asisten terlalu lama menjawab. Coba lagi sebentar lagi, atau tanyakan langsung ke admin toko.",
  AI_BUDGET_EXCEEDED: (d) =>
    d?.scope === "user"
      ? "Kuota pertanyaan Anda hari ini sudah habis. Kuota terisi lagi besok; sementara itu, tanyakan ke admin toko."
      : "Asisten sedang menerima terlalu banyak pertanyaan hari ini. Coba lagi besok, atau tanyakan ke admin toko.",
  AI_INPUT_TOO_LONG: (d) => assistantTooLongMessage(typeof d?.max === "number" ? d.max : undefined),
};

export const assistantTooLongMessage = (max?: number) =>
  max ? `Pertanyaan terlalu panjang. Ringkas jadi paling banyak ${max} karakter.` : "Pertanyaan terlalu panjang. Ringkas lalu kirim lagi.";

/** The API's error code (`OUT_OF_STOCK`, `AI_TIMEOUT`, …), or undefined for a network failure or a non-API error. */
export function errorCode(err: unknown): string | undefined {
  if (!axios.isAxiosError(err)) return undefined;
  return (err.response?.data as { error?: { code?: string } } | undefined)?.error?.code;
}

export function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const e = (err.response?.data as { error?: { code?: string; message?: string; details?: Details } } | undefined)
      ?.error;
    if (e?.code && MESSAGES[e.code]) return MESSAGES[e.code]!(e.details, "Data yang dimasukkan tidak valid.");
    if (e?.message) return e.message;
    if (!err.response) return "Tidak ada koneksi ke server. Periksa internet Anda lalu coba lagi.";
    // A gateway error without an API body: the server is still starting or is down.
    return err.response.status >= 500 ? "Server belum siap. Tunggu sebentar lalu coba lagi." : err.message;
  }
  return err instanceof Error ? err.message : "Terjadi kesalahan";
}
