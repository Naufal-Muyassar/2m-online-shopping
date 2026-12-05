import { createRoot } from "react-dom/client";
import { DashboardEmbed } from "../DashboardEmbed";
const q = new URLSearchParams(location.search);
(window as any).__coba = 0;
createRoot(document.getElementById("root")!).render(
  <DashboardEmbed src={`http://localhost:5001/${q.get("s")}`} urlTabBaru="http://localhost:5001/tidur" batasWaktuMs={2500} tinggi={300} modeSinyal={q.get("m") === "opsional" ? "opsional" : "wajib"}
    onCobaLagi={() => { (window as any).__coba++; }} />
);
