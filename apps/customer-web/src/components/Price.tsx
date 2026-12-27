import { formatIDR } from "@2m/shared";
import { discountPercent } from "@2m/promo";
import { cn } from "../lib/utils";

/** A product's price; with a discount, the cut and the old price struck through. `className` sizes the price itself. */
export function Price({ price, compareAt, className }: { price: number; compareAt: number | null; className?: string }) {
  const cut = discountPercent(price, compareAt);
  return (
    <span className="flex flex-col">
      {cut !== null && (
        <span className="flex items-center gap-1.5 text-xs">
          <span className="pill pill-promo px-1.5 py-0 font-extrabold tabular-nums">
            <span className="sr-only">Diskon </span>-{cut}%
          </span>
          <s className="truncate font-medium tabular-nums text-muted-foreground">
            <span className="sr-only">Harga sebelum diskon </span>
            {formatIDR(compareAt!)}
          </s>
        </span>
      )}
      <span className={cn("font-extrabold tabular-nums tracking-tight text-primary-pressed", className)}>{formatIDR(price)}</span>
    </span>
  );
}
