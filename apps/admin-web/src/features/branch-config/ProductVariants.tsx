import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PRODUCT_GROUP_NAME_MAX,
  VARIANT_LABEL_MAX,
  parseSize,
  type CatalogProduct,
  type ProductGroup,
  type ProductGroupsResponse,
} from "@2m/shared";
import { Dialog } from "../../components/Dialog";
import { Select } from "../../components/Select";
import { api, errorMessage } from "../../lib/api";
import { useToast } from "../../lib/toast";

// Same key as CATALOG_KEY in CatalogSection, one level down, so a product edit refreshes the counts too.
const GROUPS_KEY = ["admin-catalog", "groups"];

const useProductGroups = () =>
  useQuery({
    queryKey: GROUPS_KEY,
    queryFn: async () => (await api.get<ProductGroupsResponse>("/admin/catalog/groups")).data.groups,
  });

export interface VariantDraft {
  // "" = not in a group
  groupId: string;
  label: string;
  sort: string;
  isEcer: boolean;
}

export const variantFrom = (p?: CatalogProduct): VariantDraft => ({
  groupId: p?.group_id ?? "",
  label: p?.variant_label ?? "",
  sort: String(p?.variant_sort ?? 0),
  isEcer: p?.is_ecer ?? false,
});

export const variantPayload = (v: VariantDraft) => ({
  group_id: v.groupId || null,
  variant_label: v.groupId ? v.label.trim() : null,
  variant_sort: Number(v.sort || 0),
  is_ecer: v.isEcer,
});

export function VariantFields({
  value,
  onChange,
  disabled,
}: {
  value: VariantDraft;
  onChange: (next: VariantDraft) => void;
  disabled: boolean;
}) {
  const groups = useProductGroups();
  const unreadable = value.label.trim() !== "" && parseSize(value.label) === null;

  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4" aria-labelledby="variant-heading">
      <div>
        <h3 id="variant-heading" className="font-bold">
          Varian ukuran
        </h3>
        <p className="text-sm text-muted-foreground">
          Produk dalam satu grup tampil sebagai pilihan ukuran. Harga, stok, dan berat tetap milik SKU masing-masing.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="field-label">Grup</span>
        <Select
          label="Grup varian"
          value={value.groupId}
          disabled={disabled}
          onChange={(groupId) => onChange({ ...value, groupId })}
          options={[
            { value: "", label: "Tanpa grup" },
            ...(groups.data ?? []).map((g) => ({ value: g.id, label: g.name, hint: g.category ?? "kosong" })),
          ]}
        />
        {groups.isError && (
          <p className="alert-box" role="alert">
            {errorMessage(groups.error)}
          </p>
        )}
      </div>
      {value.groupId !== "" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <label className="field-label flex flex-col gap-1.5">
            Label ukuran
            <input
              className="field"
              value={value.label}
              maxLength={VARIANT_LABEL_MAX}
              placeholder="Misalnya 2 L atau ½ kg"
              disabled={disabled}
              onChange={(e) => onChange({ ...value, label: e.target.value })}
            />
          </label>
          <label className="field-label flex flex-col gap-1.5">
            Urutan
            <input
              className="field tabular-nums"
              inputMode="numeric"
              value={value.sort}
              maxLength={3}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, sort: e.target.value.replace(/\D/g, "") })}
            />
          </label>
        </div>
      )}
      {value.groupId !== "" && unreadable && (
        <p className="notice">Asisten tidak bisa membaca ukuran dari label ini. Label tetap bisa disimpan.</p>
      )}
      <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={value.isEcer}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, isEcer: e.target.checked })}
        />
        Ecer (dibungkus atau ditimbang toko)
      </label>
    </section>
  );
}

function GroupRow({ group }: { group: ProductGroup }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState(group.name);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: GROUPS_KEY });
  const rename = useMutation({
    mutationFn: async () => api.patch(`/admin/catalog/groups/${group.id}`, { name: name.trim() }),
    onSuccess: () => toast("success", "Nama grup disimpan"),
    onError: (e) => toast("error", errorMessage(e)),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async () => api.delete(`/admin/catalog/groups/${group.id}`),
    onSuccess: () => toast("success", `Grup ${group.name} dihapus`),
    onError: (e) => toast("error", errorMessage(e)),
    onSettled: refresh,
  });
  const busy = rename.isPending || remove.isPending;
  const changed = name.trim() !== "" && name.trim() !== group.name;

  return (
    <li className="list-row flex-wrap">
      <form
        className="flex min-w-0 flex-1 basis-64 items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed && !busy) rename.mutate();
        }}
      >
        <input
          className="field min-w-0 flex-1"
          aria-label={`Nama grup ${group.name}`}
          value={name}
          maxLength={PRODUCT_GROUP_NAME_MAX}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn btn-secondary btn-sm" disabled={!changed || busy}>
          Simpan
        </button>
      </form>
      <span className="t-label tabular-nums">{group.product_count} produk</span>
      {/* Only an empty group can go, so nothing a customer sees changes. */}
      <button
        type="button"
        className="btn btn-danger-quiet btn-sm"
        disabled={group.product_count > 0 || busy}
        title={group.product_count > 0 ? "Keluarkan produknya dulu" : undefined}
        aria-label={`Hapus grup ${group.name}`}
        onClick={() => remove.mutate()}
      >
        Hapus
      </button>
    </li>
  );
}

export function ProductGroupsDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const groups = useProductGroups();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: async () => api.post("/admin/catalog/groups", { name: name.trim() }),
    onSuccess: () => {
      setName("");
      toast("success", "Grup dibuat. Pasang produk lewat tombol Ubah di katalog.");
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: GROUPS_KEY }),
  });

  return (
    <Dialog title="Grup varian" wide>
      <div className="flex flex-col gap-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && !create.isPending) create.mutate();
          }}
        >
          <input
            className="field min-w-0 flex-1"
            aria-label="Nama grup baru"
            placeholder="Nama grup baru, misalnya Gula Pasir"
            value={name}
            maxLength={PRODUCT_GROUP_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <button type="submit" className="btn btn-primary" disabled={!name.trim() || create.isPending}>
            Tambah
          </button>
        </form>
        {create.isError && (
          <p className="alert-box" role="alert">
            {errorMessage(create.error)}
          </p>
        )}
        {groups.isLoading && <div className="skeleton h-14" role="status" aria-busy="true" aria-label="Memuat" />}
        {groups.isError && (
          <p className="alert-box" role="alert">
            {errorMessage(groups.error)}
          </p>
        )}
        {groups.data?.length === 0 && (
          <div className="empty-state">
            <p>Belum ada grup.</p>
          </div>
        )}
        {!!groups.data?.length && (
          <ul className="list max-h-[50vh] overflow-y-auto">
            {groups.data.map((g) => (
              <GroupRow key={g.id} group={g} />
            ))}
          </ul>
        )}
        <div className="dialog-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </Dialog>
  );
}
