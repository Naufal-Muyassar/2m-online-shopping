import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { PROMO_BANNERS_MAX, PROMO_BANNERS_SHOWN, type AdminProductsResponse, type AdminPromoBanner } from "@2m/shared";
import { Dialog, formatDateLabel } from "@2m/ui";
import { IconChevronDown, IconImage, IconPlus } from "../../components/Icons";
import { api, errorMessage } from "../../lib/api";
import { useToast } from "../../lib/toast";
import { useBranch } from "../branch-config/BranchProvider";
import { BannerEditor } from "./BannerEditor";
import { BannerPreview } from "./BannerPreview";
import { inputOf, usePromo, usePromoCache } from "./hooks";
import { ShelfSection } from "./ShelfSection";

// The shop's day, whatever the clock of this computer says.
const shopToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });

type State = "live" | "waiting" | "planned" | "ended" | "hidden";

const STATES: Record<State, { label: string; pill: string }> = {
  live: { label: "Tampil", pill: "pill-success" },
  waiting: { label: "Menunggu giliran", pill: "pill-warning" },
  planned: { label: "Terjadwal", pill: "pill-info" },
  ended: { label: "Berakhir", pill: "" },
  hidden: { label: "Disembunyikan", pill: "" },
};

// The shop shows the first few that are on today; the rest wait for a place.
function statesOf(banners: AdminPromoBanner[]): State[] {
  const today = shopToday();
  let shown = 0;
  return banners.map((b) => {
    if (!b.is_active) return "hidden";
    if (b.ends_on && b.ends_on < today) return "ended";
    if (b.starts_on && b.starts_on > today) return "planned";
    return ++shown <= PROMO_BANNERS_SHOWN ? "live" : "waiting";
  });
}

function periodOf(b: AdminPromoBanner): string {
  if (b.starts_on && b.ends_on) return `${formatDateLabel(b.starts_on)} sampai ${formatDateLabel(b.ends_on)}`;
  if (b.starts_on) return `Mulai ${formatDateLabel(b.starts_on)}`;
  if (b.ends_on) return `Sampai ${formatDateLabel(b.ends_on)}`;
  return "Tanpa batas waktu";
}

/** The shop home of one branch: its event banners and the product column. */
export function PromoSection() {
  const branchId = useBranch().branchId!;
  const toast = useToast();
  const promo = usePromo(branchId);
  const cache = usePromoCache(branchId);
  const [editing, setEditing] = useState<AdminPromoBanner | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminPromoBanner | null>(null);
  const categories = useQuery({
    queryKey: ["admin-promo-categories", branchId],
    queryFn: async () => (await api.get<AdminProductsResponse>("/admin/products", { params: { branch_id: branchId } })).data.categories,
    staleTime: 60_000,
  });

  const fail = (err: unknown) => {
    toast("error", errorMessage(err));
    void cache.reload();
  };
  const order = useMutation({
    mutationFn: async (ids: string[]) =>
      (await api.put<{ banners: AdminPromoBanner[] }>("/admin/promo/banners/order", { branch_id: branchId, ids })).data.banners,
    onSuccess: (banners) => cache.set((old) => ({ ...old, banners })),
    onError: fail,
  });
  const toggle = useMutation({
    mutationFn: async (b: AdminPromoBanner) =>
      (await api.put<AdminPromoBanner>(`/admin/promo/banners/${b.id}`, { ...inputOf(b), is_active: !b.is_active, branch_id: branchId })).data,
    onSuccess: (saved) => {
      cache.set((old) => ({ ...old, banners: old.banners.map((b) => (b.id === saved.id ? saved : b)) }));
      toast("success", saved.is_active ? `“${saved.title}” ditampilkan` : `“${saved.title}” disembunyikan`);
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: async (b: AdminPromoBanner) => api.delete(`/admin/promo/banners/${b.id}`, { params: { branch_id: branchId } }),
    onSuccess: (_res, gone) => {
      cache.set((old) => ({ ...old, banners: old.banners.filter((b) => b.id !== gone.id) }));
      toast("success", `Banner “${gone.title}” dihapus`);
      setDeleting(null);
    },
  });

  if (promo.isLoading)
    return (
      <div className="flex flex-col gap-4" role="status" aria-busy="true" aria-label="Memuat">
        <div className="skeleton h-48 rounded-xl" />
        <div className="skeleton h-64 rounded-xl" />
      </div>
    );
  if (!promo.data)
    return (
      <div className="alert-box flex flex-wrap items-center gap-3" role="alert">
        <span className="min-w-0 flex-1">{errorMessage(promo.error)}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void promo.refetch()}>
          Coba lagi
        </button>
      </div>
    );

  const { banners, shelf } = promo.data;
  const wide = !shelf.is_active || !shelf.products[shelf.source].some((p) => p.sellable_qty > 0);
  if (editing)
    return (
      <BannerEditor
        branchId={branchId}
        banner={editing === "new" ? null : editing}
        categories={categories.data ?? []}
        wide={wide}
        onSaved={(saved) => {
          cache.set((old) => ({
            ...old,
            banners: old.banners.some((b) => b.id === saved.id) ? old.banners.map((b) => (b.id === saved.id ? saved : b)) : [...old.banners, saved],
          }));
          setEditing(null);
        }}
        onClose={() => setEditing(null)}
      />
    );

  const states = statesOf(banners);
  const full = banners.length >= PROMO_BANNERS_MAX;
  const move = (from: number, to: number) => {
    const ids = banners.map((b) => b.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    order.mutate(ids);
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-4" aria-labelledby="banners-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <h2 id="banners-heading" className="t-title">
              Banner event
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Toko menampilkan paling banyak {PROMO_BANNERS_SHOWN} banner, dari urutan teratas. Banner pertama yang paling banyak dilihat.
            </p>
          </div>
          <button type="button" className="btn btn-primary" disabled={full} onClick={() => setEditing("new")}>
            <IconPlus aria-hidden="true" /> Tambah banner
          </button>
        </div>
        {full && <p className="text-sm text-muted-foreground">Sudah ada {PROMO_BANNERS_MAX} banner. Hapus yang tidak dipakai untuk menambah yang baru.</p>}

        {banners.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state-icon">
              <IconImage />
            </span>
            <p>Belum ada banner. Toko menampilkan sapaan bawaan 2M sampai banner pertama dibuat.</p>
          </div>
        ) : (
          <ol className="overflow-hidden rounded-2xl border border-border [&>li+li]:border-t [&>li+li]:border-border">
            {banners.map((b, i) => {
              const state = STATES[states[i]!];
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-4 p-3">
                  <div className="w-full overflow-hidden rounded-xl sm:w-48">
                    <BannerPreview banner={b} device="desktop" wide={wide} />
                  </div>
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="font-bold leading-snug">{b.title}</p>
                    <p className="t-label mt-1">{periodOf(b)}</p>
                    <span className={`pill pill-dot mt-2 ${state.pill}`}>{state.label}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="icon-btn" aria-label={`Naikkan ${b.title}`} disabled={i === 0 || order.isPending} onClick={() => move(i, i - 1)}>
                      <IconChevronDown className="rotate-180" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Turunkan ${b.title}`}
                      disabled={i === banners.length - 1 || order.isPending}
                      onClick={() => move(i, i + 1)}
                    >
                      <IconChevronDown />
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm min-h-11" disabled={toggle.isPending} onClick={() => toggle.mutate(b)}>
                      {b.is_active ? "Sembunyikan" : "Tampilkan"}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => setEditing(b)}>
                      Ubah
                    </button>
                    <button type="button" className="btn btn-danger-quiet btn-sm min-h-11" onClick={() => setDeleting(b)}>
                      Hapus
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <ShelfSection
        branchId={branchId}
        data={promo.data}
        onSaved={(data) => cache.set(() => data)}
        onPhoto={(productId, photo) =>
          cache.set((old) => ({ ...old, photos: [...old.photos.filter((p) => p.product_id !== productId), ...(photo ? [photo] : [])] }))
        }
      />

      {deleting && (
        <Dialog title="Hapus banner?" onClose={remove.isPending ? undefined : () => setDeleting(null)}>
          <p className="text-muted-foreground">
            “{deleting.title}” hilang dari toko dan tidak bisa dikembalikan. Pakai Sembunyikan bila banner ini akan dipakai lagi.
          </p>
          {remove.isError && (
            <p className="alert-box" role="alert">
              {errorMessage(remove.error)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" disabled={remove.isPending} onClick={() => setDeleting(null)}>
              Batal
            </button>
            <button type="button" className="btn btn-danger" disabled={remove.isPending} onClick={() => remove.mutate(deleting)}>
              {remove.isPending ? "Menghapus…" : "Hapus banner"}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
