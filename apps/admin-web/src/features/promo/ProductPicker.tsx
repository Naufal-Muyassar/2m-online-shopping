import { useDeferredValue, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { formatIDR, type AdminProduct, type AdminProductsResponse } from "@2m/shared";
import { Dialog } from "../../components/Dialog";
import { IconChevronRight, IconSearch } from "../../components/Icons";
import { api, errorMessage } from "../../lib/api";
import { ProductThumb } from "../branch-config/ProductsSection";

/** Picks one product this branch sells. */
export function ProductPicker({
  branchId,
  title,
  exclude = [],
  onPick,
  onClose,
}: {
  branchId: string;
  title: string;
  exclude?: string[];
  onPick: (p: AdminProduct) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const products = useQuery({
    queryKey: ["admin-promo-picker", branchId, q],
    queryFn: async () => (await api.get<AdminProductsResponse>("/admin/products", { params: { branch_id: branchId, q: q || undefined } })).data.products,
    placeholderData: keepPreviousData,
  });
  const rows = products.data?.filter((p) => p.is_active && !exclude.includes(p.id)) ?? [];

  return (
    <Dialog title={title} wide>
      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg text-muted-foreground" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama atau SKU…"
          aria-label="Cari produk"
          className="field rounded-full pl-11"
          autoFocus
        />
      </div>
      {products.isLoading && <div className="skeleton h-40" role="status" aria-busy="true" aria-label="Memuat" />}
      {products.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(products.error)}
        </p>
      )}
      {products.isSuccess && rows.length === 0 && (
        <div className="empty-state">
          <p>{q ? `Tidak ada produk yang cocok dengan “${q}”.` : "Tidak ada produk lain yang dijual di cabang ini."}</p>
        </div>
      )}
      {rows.length > 0 && (
        <ul className="list max-h-[50dvh] overflow-y-auto">
          {rows.map((p) => (
            <li key={p.id}>
              <button type="button" className="list-row w-full text-left" onClick={() => onPick(p)}>
                <ProductThumb src={p.image_url} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{p.name}</span>
                  <span className="t-label mt-0.5 block tabular-nums">
                    {formatIDR(p.price)} · {p.sellable_qty > 0 ? `stok ${p.sellable_qty}` : "stok habis"}
                  </span>
                </span>
                <IconChevronRight aria-hidden="true" className="row-arrow text-lg" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Tutup
        </button>
      </div>
    </Dialog>
  );
}
