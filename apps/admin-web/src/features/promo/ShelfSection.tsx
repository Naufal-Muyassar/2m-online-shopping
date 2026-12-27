import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  formatIDR,
  PROMO_SHELF_MAX,
  PROMO_SHELF_TITLE_MAX,
  type AdminPromoPhoto,
  type AdminPromoResponse,
  type PromoProduct,
  type PromoShelfInput,
  type PromoShelfSource,
} from "@2m/shared";
import { categoryTone, discountPercent, PromoTile } from "@2m/promo";
import { IconChevronDown, IconImage, IconPlus, IconTrash } from "../../components/Icons";
import { api, errorMessage } from "../../lib/api";
import { useToast } from "../../lib/toast";
import { ProductPhotoDialog } from "./ProductPhotoDialog";
import { ProductPicker } from "./ProductPicker";

export type ShelfItem = Pick<PromoProduct, "id" | "name" | "unit" | "category" | "price" | "compare_at_price" | "sellable_qty" | "image_url">;

const SOURCES: { id: PromoShelfSource; label: string; title: string; hint: string; empty: string }[] = [
  {
    id: "discount",
    label: "Produk diskon",
    title: "Sedang diskon",
    hint: "Semua produk yang punya harga sebelum diskon, potongan terbesar dulu.",
    empty: "Belum ada produk diskon. Isi Harga sebelum diskon di Config, tab Produk, lalu Ubah.",
  },
  {
    id: "best_seller",
    label: "Terlaris",
    title: "Terlaris",
    hint: "Dihitung dari pesanan yang selesai dalam 30 hari terakhir.",
    empty: "Belum ada pesanan selesai dalam 30 hari terakhir.",
  },
  {
    id: "manual",
    label: "Pilih sendiri",
    title: "Pilihan toko",
    hint: `Anda yang menentukan produk dan urutannya, paling banyak ${PROMO_SHELF_MAX}.`,
    empty: "Belum ada produk yang dipilih.",
  },
];

/** The product column beside the banner: where its products come from, and how each one's photo looks. */
export function ShelfSection({
  branchId,
  data,
  onSaved,
  onPhoto,
}: {
  branchId: string;
  data: AdminPromoResponse;
  onSaved: (data: AdminPromoResponse) => void;
  onPhoto: (productId: string, photo: AdminPromoPhoto | null) => void;
}) {
  const toast = useToast();
  const { shelf } = data;
  const [active, setActive] = useState(shelf.is_active);
  const [title, setTitle] = useState(shelf.title);
  const [source, setSource] = useState(shelf.source);
  const [picked, setPicked] = useState<ShelfItem[]>(shelf.products.manual);
  const [adding, setAdding] = useState(false);
  const [framing, setFraming] = useState<ShelfItem | null>(null);

  const spec = SOURCES.find((s) => s.id === source)!;
  const rows: ShelfItem[] = source === "manual" ? picked : shelf.products[source];
  const photoOf = (id: string) => data.photos.find((p) => p.product_id === id) ?? null;
  const same = (a: ShelfItem[], b: ShelfItem[]) => a.length === b.length && a.every((p, i) => p.id === b[i]!.id);
  const dirty = active !== shelf.is_active || title !== shelf.title || source !== shelf.source || !same(picked, shelf.products.manual);

  const save = useMutation({
    mutationFn: async () => {
      const body: PromoShelfInput = { branch_id: branchId, is_active: active, title, source, product_ids: picked.map((p) => p.id) };
      return (await api.put<AdminPromoResponse>("/admin/promo/shelf", body)).data;
    },
    onSuccess: (saved) => {
      toast("success", "Kolom produk disimpan");
      setTitle(saved.shelf.title);
      setPicked(saved.shelf.products.manual);
      onSaved(saved);
    },
  });

  const move = (from: number, to: number) =>
    setPicked((list) => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });

  // The suggested title follows the source until the admin writes their own.
  const chooseSource = (next: PromoShelfSource) => {
    if (SOURCES.some((s) => s.title === title)) setTitle(SOURCES.find((s) => s.id === next)!.title);
    setSource(next);
  };

  return (
    <section className="card flex flex-col gap-4" aria-labelledby="shelf-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="shelf-heading" className="t-title">
            Kolom produk
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Tampil di samping banner di komputer, dan di bawahnya di HP. Produk yang habis tidak ikut tampil.</p>
        </div>
        <button type="button" className="btn btn-primary" disabled={!dirty || !title.trim() || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? "Menyimpan…" : "Simpan kolom"}
        </button>
      </div>
      {save.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(save.error)}
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3" role="radiogroup" aria-label="Isi kolom">
        {SOURCES.map((s) => (
          <label key={s.id} className="option-row items-start" data-selected={source === s.id}>
            <input type="radio" name="shelf-source" className="mt-0.5 size-5 shrink-0 accent-primary" checked={source === s.id} onChange={() => chooseSource(s.id)} />
            <span className="min-w-0">
              <span className="block font-bold">{s.label}</span>
              <span className="mt-0.5 block text-sm font-medium text-muted-foreground">{s.hint}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-2">
        <label className="field-label flex flex-col gap-1.5">
          Judul kolom
          <input className="field" value={title} maxLength={PROMO_SHELF_TITLE_MAX} aria-invalid={!title.trim()} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="option-row min-h-11 py-2" data-selected={active}>
          <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Tampilkan di toko
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state">
          <p>{spec.empty}</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-border [&>li+li]:border-t [&>li+li]:border-border">
          {rows.map((p, i) => {
            const cut = discountPercent(p.price, p.compare_at_price);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-3">
                <PromoTile imageUrl={p.image_url} photo={photoOf(p.id)} tone={categoryTone(p.category)} fallback={<IconImage />} className="size-14 shrink-0" />
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block font-bold leading-snug">{p.name}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm tabular-nums">
                    <b>{formatIDR(p.price)}</b>
                    {cut !== null && (
                      <>
                        <s className="text-muted-foreground">{formatIDR(p.compare_at_price!)}</s>
                        <span className="pill pill-promo">-{cut}%</span>
                      </>
                    )}
                    {p.sellable_qty <= 0 && <span className="pill pill-danger">Habis, tidak tampil</span>}
                  </span>
                </span>
                <span className="flex flex-wrap gap-2">
                  {source === "manual" && (
                    <>
                      <button type="button" className="icon-btn" aria-label={`Naikkan ${p.name}`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                        <IconChevronDown className="rotate-180" />
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Turunkan ${p.name}`} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>
                        <IconChevronDown />
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Keluarkan ${p.name}`} onClick={() => setPicked((l) => l.filter((x) => x.id !== p.id))}>
                        <IconTrash />
                      </button>
                    </>
                  )}
                  <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => setFraming(p)}>
                    <IconImage aria-hidden="true" /> Atur foto
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 0 && rows.filter((p) => p.sellable_qty > 0).length < 3 && (
        <p className="text-sm text-muted-foreground">Kolom ini paling pas berisi tiga produk atau lebih.</p>
      )}
      {source === "manual" && (
        <button type="button" className="btn btn-secondary self-start" disabled={picked.length >= PROMO_SHELF_MAX} onClick={() => setAdding(true)}>
          <IconPlus aria-hidden="true" /> Tambah produk
        </button>
      )}

      {adding && (
        <ProductPicker
          branchId={branchId}
          title="Tambah ke kolom produk"
          exclude={picked.map((p) => p.id)}
          onPick={(p) => {
            setPicked((l) => [...l, p]);
            setAdding(false);
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {framing && (
        <ProductPhotoDialog
          branchId={branchId}
          product={framing}
          photo={photoOf(framing.id)}
          onSaved={(photo) => {
            onPhoto(framing.id, photo);
            setFraming(null);
          }}
          onClose={() => setFraming(null)}
        />
      )}
    </section>
  );
}
