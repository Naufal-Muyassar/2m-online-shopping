import { useEffect, useMemo, useState } from "react";
import { FAILED_REASONS, type FailedReason } from "@2m/shared";
import { Select } from "@2m/ui";
import { Button } from "@/components/ui/button";
import { FaCamera, FaCheck, FaExclamationTriangle, FaRedoAlt, FaTimes, FaTruck } from "react-icons/fa";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { STEPS, useProofSubmit, type ProofTarget } from "./useProofSubmit";

const REASON_LABELS: Record<FailedReason, string> = {
  CUSTOMER_UNREACHABLE: "Pelanggan tidak bisa dihubungi",
  ADDRESS_NOT_FOUND: "Alamat tidak ditemukan",
  REFUSED: "Pelanggan menolak pesanan",
  OTHER: "Lainnya",
};

const COPY = {
  ON_DELIVERY: {
    title: "Foto barang",
    hint: "Foto semua barang dalam satu bingkai. Pelanggan melihat foto ini, jadi pastikan data pesanan lain tidak ikut terfoto.",
    submit: "Kirim foto & berangkat",
    done: "Pengantaran dimulai.",
    Icon: FaTruck,
  },
  DELIVERED: { title: "Selesai antar", hint: null, submit: "Kirim bukti & selesai", done: "Pesanan selesai diantar.", Icon: FaCheck },
  FAILED: { title: "Gagal kirim", hint: null, submit: "Kirim laporan gagal", done: "Pengiriman dicatat gagal.", Icon: FaExclamationTriangle },
} as const;

interface Props {
  orderId: string;
  mode: ProofTarget;
  onDone: () => void;
  onCancel: () => void;
}

export function ProofFlow({ orderId, mode, onDone, onCancel }: Props) {
  const { notify } = useToast();
  const { run, reset, step, uploadPct, running } = useProofSubmit(orderId);
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState<FailedReason | "">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  const copy = COPY[mode];
  const failed = mode === "FAILED";
  const canSubmit = !!file && (!failed || (reason !== "" && (note.trim() !== "" || reason !== "OTHER")));

  const submit = async () => {
    if (!file) return;
    setError(null);
    try {
      await run({ file, to: mode, reason: failed ? (reason as FailedReason) : undefined, note: failed ? note.trim() : undefined });
      notify("success", copy.done);
      onDone();
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      notify("error", msg);
    }
  };

  return (
    <section className="card flex animate-rise flex-col gap-4">
      <h2 className="t-title">{copy.title}</h2>
      {copy.hint && <p className="text-muted-foreground">{copy.hint}</p>}

      {failed && (
        <>
          <div className="field-label flex flex-col gap-1.5">
            <span>Alasan</span>
            <Select<FailedReason | "">
              label="Alasan"
              placeholder="Pilih alasan…"
              className="h-14 w-full rounded-[var(--radius)] text-lg"
              value={reason}
              onChange={setReason}
              disabled={running}
              options={FAILED_REASONS.map((r) => ({ value: r, label: REASON_LABELS[r] }))}
            />
          </div>
          <label className="field-label flex flex-col gap-1.5">
            Catatan
            <textarea
              className="field min-h-24 text-lg"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={running}
            />
          </label>
        </>
      )}

      <div className="flex flex-col gap-2">
        <span className="field-label">Foto bukti</span>
        {preview && <img src={preview} alt="Pratinjau foto bukti" className="max-h-64 w-full animate-fade-in rounded-md border border-border object-contain" />}
        <label className={cn("photo-add", preview ? "photo-add-row" : "photo-add-wide")} aria-disabled={running}>
          <FaCamera aria-hidden="true" className="text-xl" />
          {preview ? "Ganti foto" : "Ambil foto bukti"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={running}
            className="sr-only"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              // Closing the camera without a photo keeps the one already taken.
              if (!picked) return;
              setFile(picked);
              reset();
            }}
          />
        </label>
      </div>

      {step >= 0 && (
        <ol className="flex flex-col gap-1.5 rounded-lg bg-background p-3.5 tabular-nums" aria-label="Progres">
          {STEPS.map((label, i) => (
            <li key={label} className={i < step ? "font-medium text-success" : i === step ? "font-bold" : "text-muted-foreground"}>
              {i < step ? "✓" : i === step && running ? "…" : "•"} {label}
              {i === 2 && step === 2 && running ? ` (${uploadPct}%)` : ""}
            </li>
          ))}
        </ol>
      )}

      {error && (
        <p role="alert" className="alert-box">
          {error}
        </p>
      )}

      <Button variant={failed ? "destructive" : "primary"} loading={running} disabled={!canSubmit} onClick={submit}>
        {error ? <FaRedoAlt aria-hidden="true" /> : <copy.Icon aria-hidden="true" />}
        {error ? "Coba lagi" : copy.submit}
      </Button>
      <Button variant="secondary" disabled={running} onClick={onCancel}>
        <FaTimes aria-hidden="true" />
        Batal
      </Button>
    </section>
  );
}
