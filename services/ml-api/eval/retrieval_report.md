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
