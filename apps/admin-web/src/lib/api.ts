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
  platform: "admin-web",
  appVersion: "0.0.0",
  getToken: () => accessToken,
  setToken: (token) => {
    accessToken = token;
    if (!token) onSessionLost();
  },
});

const CODE_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "No. HP/email atau password salah.",
  INSUFFICIENT_BALANCE: "Saldo kurir tidak cukup. Periksa saldo terbaru lalu coba lagi.",
  IDEMPOTENCY_CONFLICT: "Penarikan ini sudah tercatat dengan jumlah lain. Periksa riwayat saldo kurir.",
  ACCOUNT_EXISTS: "No. HP atau email sudah dipakai akun lain.",
  PRODUCT_NOT_FOUND: "Produk ini tidak ada di cabang ini. Muat ulang daftar produk.",
  BRANCH_NOT_FOUND: "Cabang tidak ditemukan. Muat ulang halaman.",
  TEMPLATE_INCOMPLETE: "Cabang contoh belum punya tarif ongkir atau batas pesanan. Pilih cabang lain.",
  STOCK_UNAVAILABLE: "Stok sedang tidak bisa diperbarui. Coba lagi sebentar lagi.",
  VALIDATION_ERROR: "Isian belum valid. Periksa lagi kolom yang ditandai.",
  FORBIDDEN: "Akun ini tidak punya akses untuk tindakan itu.",
  PRODUCT_ALREADY_IN_BRANCH: "Produk ini sudah dijual di cabang ini. Cari di daftar produk untuk mengubah harga atau stoknya.",
  INVALID_TRANSITION: "Status order sudah berubah, jadi tindakan ini tidak bisa lagi. Muat ulang daftar order.",
  ORDER_NOT_FOUND: "Order tidak ditemukan di cabang ini.",
  ADMIN_NOT_FOUND: "Akun admin tidak ditemukan. Muat ulang daftar cabang.",
  SKU_EXISTS: "SKU itu sudah ada di katalog. Pakai SKU lain atau ubah produk yang sudah ada.",
  VARIANT_LABEL_TAKEN: "Grup itu sudah punya varian dengan label yang sama. Pakai label lain.",
  VARIANT_CATEGORY_MISMATCH: "Produk dalam satu grup harus satu kategori.",
  VARIANT_LABEL_REQUIRED: "Produk dalam grup wajib punya label ukuran.",
  GROUP_NAME_TAKEN: "Sudah ada grup dengan nama itu.",
  GROUP_NOT_EMPTY: "Grup masih berisi produk. Keluarkan produknya dulu.",
  COMPARE_PRICE_TOO_LOW: "Harga sebelum diskon harus lebih tinggi dari harga jual.",
  BANNER_NOT_FOUND: "Banner tidak ditemukan. Muat ulang halaman.",
  BANNER_LIMIT_REACHED: "Jumlah banner sudah penuh. Hapus yang tidak dipakai dulu.",
  BANNER_LIST_CHANGED: "Daftar banner baru saja diubah admin lain. Urutan terbaru sudah dimuat, coba lagi.",
  CATEGORY_NOT_FOUND: "Cabang ini tidak menjual produk di kategori itu. Pilih kategori lain.",
  GROUP_NOT_FOUND: "Grup tidak ditemukan. Muat ulang daftar grup.",
  IMAGE_NOT_UPLOADED: "Ada foto yang belum selesai diunggah. Hapus foto itu lalu unggah lagi.",
  WITHDRAWAL_NOT_FOUND: "Penarikan tidak ditemukan di cabang ini. Muat ulang riwayat saldo.",
  COURIER_NOT_FOUND: "Kurir tidak ditemukan di cabang ini. Muat ulang daftar kurir.",
  REFUND_NOT_FOUND: "Refund tidak ditemukan di cabang ini. Muat ulang daftar refund.",
  REFUND_NEEDS_DESTINATION: "Customer belum mengisi rekening tujuan. Tunggu sampai rekening terisi.",
  REFUND_ALREADY_COMPLETED: "Refund ini sudah selesai dengan bukti lain. Muat ulang daftar refund.",
  REFUND_EXCEEDS_ORDER: "Jumlah refund melebihi total pesanan yang belum direfund.",
  ORDER_NOT_PAID: "Pesanan ini belum pernah dibayar, jadi tidak bisa direfund.",
  PROOF_NOT_UPLOADED: "Bukti transfer belum terunggah. Unggah ulang fotonya.",
  IDEMPOTENCY_KEY_REUSED: "Permintaan ini sudah tercatat dengan isi lain. Tutup lalu buka lagi formnya.",
};

export function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const error = (err.response?.data as { error?: { code?: string; message?: string } } | undefined)?.error;
    if (error?.code && CODE_MESSAGES[error.code]) return CODE_MESSAGES[error.code]!;
    if (error?.message) return error.message;
    if (!err.response) return "Tidak ada koneksi ke server. Periksa internet Anda lalu coba lagi.";
    // A gateway error without an API body: the server is still starting or is down.
    return err.response.status >= 500 ? "Server belum siap. Tunggu sebentar lalu coba lagi." : err.message;
  }
  return err instanceof Error ? err.message : "Terjadi kesalahan";
}
