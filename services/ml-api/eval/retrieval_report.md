# Retrieval `/v1/chat`: leksikal vs dense `bge-m3`

Diukur 2026-12-01 lewat `POST /v1/chat`, LLM `qwen2.5:14b` (Ollama, GPU lokal), pengetahuan `7646f202a04e`, `faq.jsonl` 25 + `oos.jsonl` 12. "Benar" berarti dijawab dengan sedikitnya satu sumber yang ada di `passage_ids`; mutu kalimat jawaban tidak dinilai.

| | Leksikal (TF-IDF karakter) | Dense `bge-m3` + FAISS |
|---|---|---|
| Ambang `t_ret` | 0,1909 | 0,5683 |
| Potongan benar di top-3 | 24/25 | 24/25 |
| FAQ benar | 23/25 | 23/25 |
| FAQ ditolak | 2 | 2 |
| FAQ sumber salah | 0 | 0 |
| OOS ditolak | 12/12 | 12/12 |
| Skor OOS tertinggi | 0,2733 (di atas ambang; ditolak sesudah retrieval) | 0,5035 (di bawah ambang) |
| Fallback ekstraktif | 0 | 0 |
| Latensi pertanyaan yang dijawab, median / maks | 1,45 s / 2,13 s | 1,48 s / 2,47 s |

| Pertanyaan yang hasilnya gagal | Leksikal | Dense |
|---|---|---|
| "kurirnya sekarang di mana ya, bisa dilacak?" | ditolak (0,1841) | benar, `pesanan#lacak-posisi-kurir` (0,5807) |
| "produk tulisannya habis, kapan ada lagi" | benar, `layanan#stok-produk` (0,3756) | ditolak (0,5496) |
| "ada cod gak min" | ditolak; `pembayaran#metode-pembayaran` tidak masuk top-3 | ditolak; sama (skor teratas 0,4776) |

Catatan:

- Ambang dipilih dari `faq.jsonl` yang sama dengan yang diukur di sini, jadi angkanya optimistis. Dense belum lebih baik daripada leksikal pada set ini: jumlah benarnya sama, kegagalannya bertukar satu.
- `nomic-embed-text` sebelumnya gagal kalibrasi (top-3 21/25).
- Ambang `bge-m3` hanya berlaku untuk `bge-m3`. Gemini saat deploy perlu kalibrasi sendiri.
- Muat ulang `bge-m3` di Ollama terukur 1,8 s, lebih lama daripada batas embedding 1,5 s di `/v1/chat`. Menurut kode, pertanyaan pertama sesudah model dilepas dari memori (bawaan Ollama: 5 menit diam) jatuh ke leksikal.

## Gemini (konfigurasi deploy)

Diukur 2026-12-01 dari laptop (bukan dari Render) lewat `POST /v1/chat`, LLM `gemini-3.5-flash-lite`, free tier, set pertanyaan dan pengetahuan yang sama, timeout bawaan 4 s, jeda 5 s antar panggilan.

| | Leksikal | Dense `gemini-embedding-001` + FAISS |
|---|---|---|
| Ambang `t_ret` | 0,1909 | 0,7225 |
| Potongan benar di top-3 | 24/25 | 25/25 |
| FAQ benar | 22/25 | 22/25 |
| FAQ ditolak | 3 | 3 |
| FAQ sumber salah | 0 | 0 |
| OOS ditolak | 12/12 | 12/12 |
| Latensi pertanyaan yang memanggil LLM, median / p95 / maks | 0,84 / 1,03 / 1,16 s | 1,63 / 1,78 / 2,01 s |
| Token rata-rata masuk / keluar | 843 / 51 | 852 / 58 |

| Pertanyaan yang hasilnya gagal | Leksikal | Dense |
|---|---|---|
| "ada cod gak min" | ditolak LLM | ditolak, skor 0,703 di bawah ambang |
| "kurirnya sekarang di mana ya, bisa dilacak?" | ditolak, skor 0,184 | benar |
| "minimal order berapa rupiah?" | ditolak LLM | benar |
| "aku telat bayar tapi saldo udah kepotong" | benar | ditolak, skor 0,721 di bawah ambang |
| "produk tulisannya habis, kapan ada lagi" | benar | ditolak LLM |

Catatan: ambang dipilih dari set yang sama (optimistis) dan sengaja tidak diturunkan. Jumlah benar kedua retriever sama; dense dipakai saat deploy karena potongan yang benar selalu masuk top-3 dan memenuhi RAG dengan embedding + vector DB (AE-G1). Model `gemini-2.5-*` tidak dipakai (sudah digantikan Google). Parameter thinking tidak diatur: pada uji coba, `gemini-3.5-flash-lite` tidak melaporkan token thinking.

## Uji ulang 2026-12-10

Knowledge `d29f3aee92d4` (FAQ ongkir berubah), ambang dikalibrasi ulang, `faq.jsonl` kini 37 dan `oos.jsonl` 12, prompt `faq-v2`, semuanya lewat `POST /v1/chat` dari laptop.

| | `qwen2.5:14b` + `bge-m3` | `gemini-3.5-flash-lite` + `gemini-embedding-001` |
|---|---|---|
| Ambang dense (leksikal 0,1871) | 0,5683 | 0,727 |
| FAQ benar | 36/37 | 37/37 |
| FAQ ditolak / sumber salah | 0 / 1 | 0 / 0 |
| Dijawab kutipan (fallback) | 1 | 1 (Gemini HTTP 503) |
| OOS ditolak | 12/12 | 12/12 |
| Latensi pertanyaan yang memanggil LLM, median / maks | 1,64 / 2,66 s | 1,50 / 3,67 s |

Yang salah sumber: "barang yang dikirim beda sama yang aku pesan, gimana?" dijawab dari `pesanan#barang-yang-diterima-kurang`.

Bila indeks Gemini gagal dibangun (terjadi sekali karena kuota embedding per menit habis), pencarian jatuh ke leksikal: FAQ benar turun ke 34/37, OOS tetap 12/12 ditolak.
