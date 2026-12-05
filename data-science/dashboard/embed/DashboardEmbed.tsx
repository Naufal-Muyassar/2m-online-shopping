// Komponen embed dasbor Streamlit untuk admin web (React). Untuk Alga & Zoel.
// STATUS: diperiksa tipe (tsc, terhadap deklarasi React minimal) dan diuji 10 skenario di Chromium vs dasbor PALSU (lihat uji_browser/).
// BELUM diuji terhadap dasbor Streamlit asli di admin web: lakukan uji No. 18 skenario 3.
//
// Mengapa bukan <iframe> polos: halaman "aplikasi tertidur" milik Streamlit Community Cloud tetap memicu onLoad,
// dan tombol "bangunkan" dilaporkan pengguna tidak berfungsi di dalam iframe. Maka siap/tidaknya dasbor ditentukan oleh
// SINYAL postMessage yang dikirim app.py setelah render sukses (type: "2m-dashboard-siap"). Tanpa sinyal dalam batas
// waktu, atau ada sinyal galat, komponen menampilkan state galat dengan tombol "Coba lagi" dan "Buka di tab baru".
import { useEffect, useMemo, useState } from "react";

type Status = "memuat" | "siap" | "galat";

export type DashboardEmbedProps = {
  /** URL dasbor lengkap dengan token, mis. `${DASH_URL}/?embed=true&token=${token}` */
  src: string;
  /** URL dasbor tanpa token; dibuka di tab baru agar aplikasi yang tertidur bisa dibangunkan */
  urlTabBaru?: string;
  /** Batas tunggu sinyal siap (ms). Aplikasi yang sedang bangun bisa butuh 30-60 detik. */
  batasWaktuMs?: number;
  tinggi?: number | string;
  /** Dipanggil saat "Coba lagi" agar induk menerbitkan token baru (token berumur pendek) */
  onCobaLagi?: () => void;
  /**
   * "wajib" (default): dasbor dianggap siap HANYA bila mengirim sinyal postMessage. Mendeteksi aplikasi tertidur/gagal.
   * "opsional": iframe yang selesai dimuat dianggap siap. Pakai HANYA bila sinyal tidak bisa dikirim (mis. versi Streamlit
   * tertentu); konsekuensinya halaman "aplikasi tertidur" ikut dianggap siap.
   */
  modeSinyal?: "wajib" | "opsional";
};

export function DashboardEmbed({ src, urlTabBaru, batasWaktuMs = 20000, tinggi = 900, onCobaLagi, modeSinyal = "wajib" }: DashboardEmbedProps) {
  const [status, setStatus] = useState<Status>("memuat");
  const [pesan, setPesan] = useState("");
  const [percobaan, setPercobaan] = useState(0);

  const origin = useMemo(() => {
    try {
      return new URL(src).origin;
    } catch {
      return "";
    }
  }, [src]);

  useEffect(() => {
    setStatus("memuat");
    setPesan("");
    const onMessage = (e: MessageEvent) => {
      // Sinyal hanya mengubah state UI (tidak membawa data). Dikirim dari iframe komponen Streamlit; asal bisa "null"
      // bila iframe itu tidak same-origin, karena itu "null" ikut diterima. Verifikasi di browser sungguhan.
      if (e.origin !== origin && e.origin !== "null") return;
      const t = (e.data && (e.data as { type?: string }).type) || "";
      if (t === "2m-dashboard-siap") setStatus("siap");
      if (t === "2m-dashboard-galat") {
        setStatus("galat");
        setPesan(String((e.data as { pesan?: string }).pesan || ""));
      }
    };
    window.addEventListener("message", onMessage);
    const timer = window.setTimeout(() => {
      // Dua pembaruan terpisah: tidak ada efek samping di dalam fungsi updater (aman di React Strict Mode).
      setStatus((s) => (s === "memuat" ? "galat" : s));
      setPesan((p) => p || "Dasbor tidak merespons. Aplikasi mungkin sedang tertidur atau tidak dapat dijangkau.");
    }, batasWaktuMs);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
    };
  }, [src, origin, percobaan, batasWaktuMs]);

  const cobaLagi = () => {
    onCobaLagi?.();
    setPercobaan((n) => n + 1);
  };

  return (
    <div style={{ position: "relative", width: "100%", height: tinggi }}>
      <iframe
        key={`${src}-${percobaan}`}
        src={src}
        title="Dasbor bisnis 2M Sembako"
        style={{ width: "100%", height: "100%", border: 0, visibility: status === "siap" ? "visible" : "hidden" }}
        referrerPolicy="strict-origin"
        onLoad={() => {
          if (modeSinyal === "opsional") setStatus((s) => (s === "memuat" ? "siap" : s));
        }}
        onError={() => {
          setStatus("galat");
          setPesan("Gagal memuat dasbor.");
        }}
      />
      {status !== "siap" && (
        <div
          role={status === "galat" ? "alert" : "status"}
          style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, textAlign: "center", padding: 24 }}
        >
          {status === "memuat" ? (
            <p>Memuat dasbor… (jika baru dibangunkan, bisa sampai satu menit)</p>
          ) : (
            <>
              <strong>Dasbor tidak dapat dimuat</strong>
              <span>{pesan || "Terjadi kesalahan."}</span>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" onClick={cobaLagi}>Coba lagi</button>
                {urlTabBaru && (
                  <a href={urlTabBaru} target="_blank" rel="noopener noreferrer">Buka di tab baru (membangunkan aplikasi)</a>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
