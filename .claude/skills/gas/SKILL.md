---
name: gas
description: Run one step of the DS-to-AE integration plan in docs/plans/ds-ae-integration.md (intent router, order status + ETA, stock, shipping, complaint handoff, sentiment, reviews, product variants). Use when the user types /gas <n> (for example /gas 1, /gas 4) or says "jalankan langkah gas n".
---

# /gas — jalankan satu langkah plan DS → AE

Argumen: `$ARGUMENTS` (nomor langkah 1–15, opsional diikuti `status` untuk hanya melihat progres).

Sumber kebenaran: `docs/plans/ds-ae-integration.md`. Jangan membaca dokumen itu seluruhnya.

## Langkah

1. **`/gas` tanpa angka atau `/gas status`:** tampilkan tabel bagian 2 beserta status `[x]`/`[ ]` setiap langkah (`grep -n "^### Langkah\|^- \[" docs/plans/ds-ae-integration.md`), lalu sarankan langkah berikutnya yang prasyaratnya sudah terpenuhi. Berhenti di sini.
2. **Baca bagian 1** (aturan bersama) dan **hanya blok `### Langkah <n>`** di bagian 3. Ambil baris langkah itu dari tabel bagian 2.
3. **Periksa model.** Jika model atau effort sesi ini berbeda dari yang tertulis, sebutkan sekali di awal ("tabel menyarankan Opus 5.5 High; ganti dulu atau lanjut?") dan tunggu jawaban. Jangan mengganti model sendiri.
4. **Periksa prasyarat.** Setiap langkah di baris "Butuh" harus sudah `[x]`. Untuk langkah 4, 6, 7, 8, dan 14, dokumen desain terkait juga harus ada. Bila belum, berhenti dan laporkan.
5. **Gerbang lingkungan.** Pastikan working tree bersih (berkas untracked lama boleh ada), lalu buat cabang dari `main` terbaru sesuai nama di blok. Untuk langkah yang menyentuh DB, pastikan `DATABASE_URL` menunjuk DB lokal. Bila masih hosted, berhenti. Jangan pernah menjalankan `db:reset*` dengan `.env` root.
6. **Kerjakan:** rencana ≤8 baris di task list → implementasi → `pnpm typecheck && pnpm test && pnpm lint` (+ `pytest` di `services/ml-api` bila Python berubah) → perbaiki atau laporkan apa adanya. Langkah desain (2, 13) tidak menulis kode.
7. **Aturan repo tetap berlaku:** CLAUDE.md (tombol `.btn`, blok SQL Supabase untuk setiap migrasi, `docs/SOURCES.md`, tanpa PII ke LLM), skill `2m-design` untuk UI, `/security-audit` bila blok memintanya.
8. **Penutup:** centang `- [x] Selesai (YYYY-MM-DD)` di blok langkah, lalu commit conventional (`feat(ai-gateway): …`, `docs(plan): …`). Jangan push atau membuat PR tanpa diminta. Jangan pernah merge.
9. **Laporan akhir** dalam Bahasa Indonesia, ≤10 baris: berkas berubah, hasil tes, yang belum terverifikasi, dan `/gas <n>` berikutnya beserta model sarannya.

Berhenti dan tanya hanya bila ada keputusan yang benar-benar milik pengguna dan tidak dijawab oleh plan atau dokumen desain.
