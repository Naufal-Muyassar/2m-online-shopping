# Basis pengetahuan `/v1/chat`

Setiap berkas `*.md` di sini (selain README ini) dibaca saat boot. Selama belum ada, `/v1/chat` menjawab 503 `AI_UNAVAILABLE`.

- Satu bagian `##` = satu potongan, dengan id `<nama-berkas>#<judul-jadi-slug>`. Teks di luar bagian `##` diabaikan. Dua bagian dengan id sama membuat seluruh basis pengetahuan ditolak.
- Tanpa LLM (atau saat LLM gagal), jawaban adalah **dua kalimat pertama** (maks 400 karakter) dari potongan teratas. Dua kalimat pertama harus sudah menjawab; butir daftar dihitung satu kalimat.
- Hanya fakta 2M yang benar dan boleh dibaca publik. Jangan mengarang kebijakan. Nomor CS resmi boleh, nomor pribadi staf tidak.
- Sediakan bagian tentang cara mengecek pesanan (menu "Pesanan Saya"): ml-api tidak melihat data pesanan.
- Bagian khusus satu cabang: taruh di berkas terpisah dengan front matter berikut; potongannya hanya terlihat oleh cabang itu.

```
---
branch_id: <uuid cabang>
---
```

## Kalibrasi ambang

Ulangi setiap kali isi berubah (dari `services/ml-api`). Perlu `eval/golden_set/faq.jsonl` (minimal 20 baris `{"question": "...", "passage_ids": ["ongkir#cara-hitung"]}`, ditulis dengan kata yang berbeda dari isi berkas) dan `oos.jsonl` (minimal 10 baris `{"question": "..."}`):

```powershell
.venv\Scripts\python -m eval.run_eval --calibrate
```

Retrieval dense baru dipakai setelah model embedding-nya punya ambang sendiri:

```powershell
$env:EMBED_PROVIDER = "ollama"; $env:EMBED_MODEL = "bge-m3"; .venv\Scripts\python -m eval.run_eval --calibrate --dense
```

Tanpa `thresholds.json`, layanan memakai ambang bawaan 0,15 yang **belum dikalibrasi** dan menulis peringatan di log.
