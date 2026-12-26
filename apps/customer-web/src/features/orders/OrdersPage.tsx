import { Link } from "react-router-dom";
import { formatIDR, groupByDay } from "@2m/shared";
import { useOrderHistory } from "../../lib/queries";
import { IconChevron, IconReceipt } from "../../components/Icons";
import { EmptyState, ErrorCard, PageSkeleton, rise } from "../../components/States";
import { ORDER_TONE, StatusPill } from "../../components/StatusPill";

// The day is in the group heading, so a row only needs the time.
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

export function OrdersPage() {
  const { data, isLoading, isError, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = useOrderHistory();

  if (isLoading) return <PageSkeleton />;
  if (isError || !data) {
    return (
      <main className="app-main">
        <ErrorCard message="Gagal memuat pesanan." onRetry={() => void refetch()} />
      </main>
    );
  }

  const orders = data.pages.flatMap((p) => p.orders);

  return (
    <main className="app-main">
      <h1 className="t-headline">Pesanan saya</h1>
      {orders.length === 0 && (
        <EmptyState icon={<IconReceipt />} title="Belum ada pesanan.">
          <Link to="/" className="btn btn-primary mt-2">
            Mulai belanja
          </Link>
        </EmptyState>
      )}
      {orders.length > 0 &&
        groupByDay(orders, (o) => o.created_at).map((group) => (
          <section key={group.key} className="flex flex-col gap-2.5" aria-label={group.heading}>
            <h2 className="date-divider">
              {group.heading}
              <span className="date-divider-count">{group.items.length} pesanan</span>
            </h2>
            <ul className="list">
              {group.items.map((o) => (
                <li key={o.id} className="animate-rise" style={rise(orders.indexOf(o))}>
                  <Link to={`/orders/${o.id}`} className="list-row py-3.5">
                    <span className="ichip max-sm:hidden" data-tone={ORDER_TONE[o.status] ?? 1}>
                      <IconReceipt />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3 font-extrabold tabular-nums tracking-tight">
                        <span className="truncate">{o.code}</span>
                        <span className="shrink-0">{formatIDR(o.grand_total)}</span>
                      </span>
                      {/* The longest status fills a phone's row by itself; the details then wrap under it. */}
                      <span className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <StatusPill status={o.status} />
                        <span className="t-label tabular-nums">
                          {fmtTime(o.created_at)} · {o.branch_name} · {o.item_count} barang
                        </span>
                      </span>
                    </span>
                    <IconChevron className="row-arrow text-lg" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      {hasNextPage && (
        <button onClick={() => void fetchNextPage()} disabled={isFetchingNextPage} className="btn btn-secondary self-start">
          {isFetchingNextPage ? "Memuat…" : "Muat lagi"}
        </button>
      )}
    </main>
  );
}
