import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { PROMO_BACKGROUNDS, PROMO_ZOOM_MAX, PROMO_ZOOM_MIN, type PromoBackground, type PromoBackgroundName, type PromoFrame } from "@2m/shared";
import { DEFAULT_FRAME, dragFocal, fillOf } from "@2m/promo";
import { IconCheck, IconImage } from "../../components/Icons";
import { Segmented } from "../../components/Segmented";
import { errorMessage } from "../../lib/api";
import { cn } from "../../lib/utils";
import { prepareFile, removeWhite } from "./image";
import { uploadPhoto } from "./hooks";

/** Draws its child at the size the shop uses, then scales it to the space here: text wraps exactly as it will there. */
export function Scaled({ width, height, children, className }: { width: number; height: number; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setScale(el.clientWidth / width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [width]);
  return (
    <div ref={ref} className={cn("w-full overflow-hidden", className)} style={{ aspectRatio: `${width} / ${height}` }}>
      {scale > 0 && <div style={{ width, height, transform: `scale(${scale})`, transformOrigin: "0 0" }}>{children}</div>}
    </div>
  );
}

const NUDGE = 2;

/** Lets the photo inside be dragged under the pointer, or moved with the arrow keys. */
export function DragPhoto({
  imgRef,
  frame,
  onFrame,
  label,
  children,
}: {
  imgRef: RefObject<HTMLImageElement>;
  frame: PromoFrame;
  onFrame: (frame: PromoFrame) => void;
  label: string;
  children: ReactNode;
}) {
  const start = useRef<{ id: number; x: number; y: number; frame: PromoFrame } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const box = imgRef.current?.parentElement?.getBoundingClientRect();
    if (!box || e.button !== 0) return;
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, frame };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const from = start.current;
    const img = imgRef.current;
    const box = img?.parentElement?.getBoundingClientRect();
    if (!from || from.id !== e.pointerId || !img?.naturalWidth || !box) return;
    const photo = { width: img.naturalWidth, height: img.naturalHeight };
    onFrame(dragFocal(from.frame, box, photo, e.clientX - from.x, e.clientY - from.y));
  };
  const end = () => {
    start.current = null;
    setDragging(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE] }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = (v: number) => Math.min(100, Math.max(0, v));
    onFrame({ ...frame, x: at(frame.x + step[0]!), y: at(frame.y + step[1]!) });
  };

  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={`${label}. Geser foto dengan tombol panah.`}
      className="promo-drag"
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

/** Fill or whole, zoom, and back to the middle. */
export function FrameControls({ frame, onFrame, label }: { frame: PromoFrame; onFrame: (frame: PromoFrame) => void; label: string }) {
  const id = useId();
  const zoom = Math.round(frame.zoom * 100);
  const moved = frame.x !== 50 || frame.y !== 50 || frame.zoom !== 1;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Segmented
        label={`Ukuran foto ${label}`}
        value={frame.fit}
        // A filled frame never shows a gap, so it does not go below 100%.
        onChange={(fit) => onFrame({ ...frame, fit, zoom: fit === "cover" ? Math.max(1, frame.zoom) : frame.zoom })}
        items={[
          { id: "cover", label: "Penuh", title: "Penuhi bingkai" },
          { id: "contain", label: "Utuh", title: "Tampilkan foto utuh" },
        ]}
        className="w-full sm:w-44"
      />
      <label htmlFor={id} className="field-label flex min-w-44 flex-1 items-center gap-3">
        Zoom
        <input
          id={id}
          type="range"
          className="h-11 min-w-0 flex-1 accent-primary"
          min={(frame.fit === "cover" ? 1 : PROMO_ZOOM_MIN) * 100}
          max={PROMO_ZOOM_MAX * 100}
          step={5}
          value={zoom}
          onChange={(e) => onFrame({ ...frame, zoom: Number(e.target.value) / 100 })}
        />
        <span className="w-11 text-right tabular-nums text-foreground">{zoom}%</span>
      </label>
      <button type="button" className="btn btn-secondary btn-sm" disabled={!moved} onClick={() => onFrame({ ...DEFAULT_FRAME, fit: frame.fit })}>
        Ke tengah
      </button>
    </div>
  );
}

const BACKGROUND_NAMES: Record<PromoBackgroundName, string> = {
  logo: "Biru 2M",
  white: "Putih",
  blue: "Biru muda",
  coral: "Koral",
  mint: "Mint",
  lilac: "Lila",
  butter: "Kuning",
  blur: "Buram dari foto",
};

function Swatch({ value, name, selected, onPick, photo }: { value: PromoBackground; name: string; selected: boolean; onPick: () => void; photo?: string | null }) {
  return (
    <button type="button" className="promo-swatch" aria-pressed={selected} aria-label={name} title={name} onClick={onPick} style={{ backgroundColor: fillOf(value) }}>
      {value === "blur" && photo && <img src={photo} alt="" />}
      {selected && (
        <span>
          <IconCheck />
        </span>
      )}
    </button>
  );
}

/** The house colours, the photo's own colours, and any other colour. */
export function BackgroundPicker({
  value,
  onChange,
  photo,
  colors,
}: {
  value: PromoBackground;
  onChange: (value: PromoBackground) => void;
  // Enables the blurred copy; null when there is no photo
  photo: string | null;
  colors: string[];
}) {
  const custom = value.startsWith("#") && !colors.includes(value);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Warna latar">
        {PROMO_BACKGROUNDS.filter((b) => b !== "blur" || photo).map((b) => (
          <Swatch key={b} value={b} name={BACKGROUND_NAMES[b]} selected={value === b} onPick={() => onChange(b)} photo={photo} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {colors.length > 0 && (
          <span role="group" aria-label="Warna dari foto" className="flex items-center gap-2">
            <span className="t-label">Dari foto</span>
            {colors.map((c) => (
              <Swatch key={c} value={c} name={`Warna foto ${c}`} selected={value === c} onPick={() => onChange(c)} />
            ))}
          </span>
        )}
        <label className="promo-color" data-selected={custom || undefined}>
          <input type="color" value={value.startsWith("#") ? value : "#3863e1"} onChange={(e) => onChange(e.target.value)} />
          Warna lain
        </label>
      </div>
    </div>
  );
}

/** One photo slot: pick, replace, clear the white paper, remove. The new photo is uploaded before `onChange`. */
export function PhotoField({
  branchId,
  url,
  onChange,
  onBusy,
  emptyLabel,
  hint,
  removable = true,
}: {
  branchId: string;
  url: string | null;
  // May take a moment (it reads the photo to frame it); a failure is shown here
  onChange: (photo: { key: string; url: string } | null) => void | Promise<void>;
  onBusy: (busy: boolean) => void;
  emptyLabel: string;
  hint?: ReactNode;
  removable?: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function run(label: string, work: () => Promise<{ key: string; url: string } | string>) {
    setBusy(label);
    onBusy(true);
    setNote(null);
    try {
      const result = await work();
      if (typeof result === "string") setNote({ error: false, text: result });
      else await onChange(result);
    } catch (err) {
      setNote({ error: true, text: errorMessage(err) });
    } finally {
      setBusy(null);
      onBusy(false);
    }
  }
  const pick = (file: File | undefined) => {
    if (file) void run("Mengunggah foto…", async () => uploadPhoto(branchId, await prepareFile(file)));
  };
  const clearWhite = () =>
    void run("Menghapus latar putih…", async () => {
      const cut = await removeWhite(url!);
      return cut ? uploadPhoto(branchId, cut) : "Latar foto ini bukan putih polos, jadi tidak ada yang dihapus.";
    });

  return (
    <div className="flex flex-col gap-2">
      <div
        className="promo-drop"
        data-over={over || undefined}
        data-empty={url ? undefined : ""}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!busy) pick(e.dataTransfer.files[0]);
        }}
      >
        <span className="promo-drop-thumb">{url ? <img src={url} alt="" /> : <IconImage aria-hidden="true" />}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="text-sm">{busy ? <span role="status">{busy}</span> : url ? hint : emptyLabel}</span>
          <span className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => input.current?.click()}>
              {url ? "Ganti foto" : "Pilih foto"}
            </button>
            {url && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={clearWhite}>
                Hapus latar putih
              </button>
            )}
            {url && removable && (
              <button type="button" className="btn btn-danger-quiet btn-sm" disabled={busy !== null} onClick={() => void onChange(null)}>
                Lepas foto
              </button>
            )}
          </span>
        </span>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          aria-label={emptyLabel}
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {note && (
        <p className={note.error ? "field-error" : "text-sm text-muted-foreground"} role={note.error ? "alert" : "status"}>
          {note.text}
        </p>
      )}
    </div>
  );
}
