# Uji browser komponen DashboardEmbed (Playwright + Chromium)
Menguji komponen terhadap halaman PALSU yang meniru dasbor Streamlit (sinyal postMessage dari iframe bersarang, app tertidur, galat,
app lambat, pesan dari origin asing, tombol Coba lagi). BUKAN uji terhadap Streamlit asli.

Prasyarat: Node, `react`, `react-dom`, `playwright` (dengan Chromium), `esbuild`.
```bash
cd dashboard/embed/uji_browser
esbuild harness.tsx --bundle --format=iife --jsx=automatic --define:process.env.NODE_ENV='"development"' --outfile=bundle.js
node uji.js          # 10 skenario; keluar kode 1 bila ada yang gagal
```
Hasil terakhir: 10 dari 10 lolos.
