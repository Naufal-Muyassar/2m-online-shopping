import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { formatIDR, type AdminPromoPhoto, type PromoFrame, type PromoPhotoInput } from "@2m/shared";
import { categoryTone, DEFAULT_FRAME, PromoTile } from "@2m/promo";
import { Dialog } from "@2m/ui";
import { IconImage } from "../../components/Icons";
import { api, errorMessage } from "../../lib/api";
import { useToast } from "../../lib/toast";
import { BackgroundPicker, DragPhoto, FrameControls, PhotoField } from "./controls";
import { usePhoto } from "./hooks";
import { loadImage, readFacts } from "./image";
import type { ShelfItem } from "./ShelfSection";

const WHOLE: PromoFrame = { ...DEFAULT_FRAME, fit: "contain", zoom: 0.85 };

/** How one product looks in the shop's column: its own photo or the catalogue's, the colour and the framing. */
export function ProductPhotoDialog({
  branchId,
  product,
  photo,
  onSaved,
  onClose,
}: {
  branchId: string;
  product: ShelfItem;
  photo: AdminPromoPhoto | null;
  onSaved: (photo: AdminPromoPhoto | null) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState({
    image_key: photo?.image_key ?? null,
    image_url: photo?.image_url ?? null,
    background: photo?.background ?? ("white" as AdminPromoPhoto["background"]),
    frame: photo?.frame ?? WHOLE,
  });
  const [uploads, setUploads] = useState(0);
  const imgRef = useRef<HTMLImageElement>(null);
  const src = draft.image_url ?? product.image_url;
  const loaded = usePhoto(src);
  const tile = { imageUrl: product.image_url, photo: draft, tone: categoryTone(product.category), fallback: <IconImage /> };
  const setFrame = (frame: PromoFrame) => setDraft((d) => ({ ...d, frame }));

  const save = useMutation({
    mutationFn: async () => {
      const body: PromoPhotoInput = { ...draft, branch_id: branchId };
      return (await api.put<AdminPromoPhoto>(`/admin/promo/products/${product.id}/photo`, body)).data;
    },
    onSuccess: (saved) => {
      toast("success", `Foto ${product.name} disimpan`);
      onSaved(saved);
    },
  });
  const reset = useMutation({
    mutationFn: async () => api.delete(`/admin/promo/products/${product.id}/photo`, { params: { branch_id: branchId } }),
    onSuccess: () => {
      toast("success", `${product.name} memakai foto katalog lagi`);
      onSaved(null);
    },
  });
  const busy = save.isPending || reset.isPending || uploads > 0;
  const error = save.error ?? reset.error;

  return (
    <Dialog title={`Foto ${product.name}`} wide onClose={busy ? undefined : onClose}>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-[13rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          {src ? (
            <DragPhoto imgRef={imgRef} frame={draft.frame} onFrame={setFrame} label={`Foto ${product.name}`}>
              <PromoTile {...tile} imgRef={imgRef} />
            </DragPhoto>
          ) : (
            <PromoTile {...tile} />
          )}
          <p className="t-label">{src ? "Geser foto untuk mengatur posisinya." : "Produk ini belum punya foto di katalog."}</p>
          <div className="flex items-center gap-3 rounded-2xl bg-background p-1.5" aria-hidden="true">
            <PromoTile {...tile} className="size-16 shrink-0" />
            <span className="min-w-0 text-sm">
              <span className="line-clamp-2 font-bold leading-snug">{product.name}</span>
              <span className="font-extrabold tabular-nums text-primary-pressed">{formatIDR(product.price)}</span>
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <PhotoField
            branchId={branchId}
            url={draft.image_url}
            onChange={async (p) => {
              if (!p) return setDraft((d) => ({ ...d, image_key: null, image_url: null, frame: WHOLE }));
              const { paper, clear } = readFacts(await loadImage(p.url));
              setDraft((d) => ({ ...d, image_key: p.key, image_url: p.url, frame: paper || clear ? WHOLE : DEFAULT_FRAME }));
            }}
            onBusy={(on) => setUploads((n) => n + (on ? 1 : -1))}
            emptyLabel={product.image_url ? "Sekarang memakai foto katalog. Unggah foto lain khusus untuk kolom ini bila perlu." : "Unggah foto produk, paling pas persegi."}
            hint="Foto khusus kolom ini."
          />
          {src && <FrameControls frame={draft.frame} onFrame={setFrame} label="produk" />}
          <div className="flex flex-col gap-1.5">
            <span className="field-label">Warna latar</span>
            <BackgroundPicker
              value={draft.background}
              onChange={(background) => setDraft((d) => ({ ...d, background }))}
              photo={src}
              colors={loaded?.facts.colors ?? []}
            />
          </div>
        </div>
      </div>
      {error && (
        <p className="alert-box" role="alert">
          {errorMessage(error)}
        </p>
      )}
      <div className="dialog-footer flex-wrap">
        {photo && (
          <button type="button" className="btn btn-danger-quiet mr-auto" disabled={busy} onClick={() => reset.mutate()}>
            Hapus pengaturan
          </button>
        )}
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
          Batal
        </button>
        <button type="button" className="btn btn-primary" disabled={busy || !src} onClick={() => save.mutate()}>
          {save.isPending ? "Menyimpan…" : uploads > 0 ? "Mengunggah…" : "Simpan"}
        </button>
      </div>
    </Dialog>
  );
}
