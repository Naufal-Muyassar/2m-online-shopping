import { Link } from "react-router-dom";
import { formatIDR } from "@2m/shared";
import { IconArrowRight, IconCart } from "../../components/Icons";
import { useCart } from "../../lib/queries";

/** The running total over the catalogue: how much is in the cart, and the way there. Hidden while the cart is empty. */
export function CartBar({ branchId }: { branchId: string }) {
  const { data } = useCart(branchId);
  const count = data?.items.reduce((n, i) => n + i.qty, 0) ?? 0;
  if (!data || count === 0) return null;
  return (
    <Link to={`/b/${branchId}/cart`} className="cart-bar animate-fade-in" aria-label={`Lihat keranjang, ${count} barang, ${formatIDR(data.subtotal)}`}>
      <span className="cart-bar-icon">
        <IconCart />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-xs font-semibold">{count} barang</span>
        <span className="block truncate font-extrabold tabular-nums tracking-tight">{formatIDR(data.subtotal)}</span>
      </span>
      <span className="hidden text-sm font-bold min-[400px]:inline">Lihat keranjang</span>
      <IconArrowRight className="shrink-0 text-lg" />
    </Link>
  );
}
