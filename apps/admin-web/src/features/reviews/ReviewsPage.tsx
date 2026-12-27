import { useState, type ComponentType, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { type AdminReviewsResponse, type ReviewCounts } from "@2m/shared";
import { Segmented, useSwapX } from "@2m/ui";
import { api, errorMessage } from "../../lib/api";
import { cn } from "../../lib/utils";
import { IconAlert, IconChat, IconCheck, IconStar } from "../../components/Icons";
import { Metric } from "../../components/Metric";
import { useBranch } from "../branch-config/BranchProvider";

type Period = "7" | "30" | "90";

// Bottom to top in a bar: negative sits on the baseline, where its height is easiest to compare.
const KINDS: { key: keyof ReviewCounts; label: string; stars: string; fill: string; tone: 2 | 3 | 5; Icon: ComponentType }[] = [
  { key: "negative", label: "Negatif", stars: "1–2 bintang", fill: "bg-destructive", tone: 2, Icon: IconAlert },
  { key: "neutral", label: "Netral", stars: "3 bintang", fill: "bg-input", tone: 5, Icon: IconChat },
  { key: "positive", label: "Positif", stars: "4–5 bintang", fill: "bg-success", tone: 3, Icon: IconCheck },
];

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
const range = (b: { from: string; to: string }) => (b.from === b.to ? day(b.from) : `${day(b.from)} – ${day(b.to)}`);
const sum = (b: ReviewCounts) => b.positive + b.neutral + b.negative;

function Trend({ trend }: { trend: AdminReviewsResponse["trend"] }) {
  const max = Math.max(1, ...trend.map(sum));
  const describe = (b: AdminReviewsResponse["trend"][number]) =>
    `${range(b)}: ${b.positive} positif, ${b.neutral} netral, ${b.negative} negatif`;
  return (
    <section className="card animate-rise space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="t-title">Tren ulasan</h2>
        <ul className="flex flex-wrap gap-3 text-sm text-muted-foreground">
          {[...KINDS].reverse().map((k) => (
            <li key={k.key} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-2.5 rounded-sm", k.fill)} />
              {k.label}
            </li>
          ))}
        </ul>
      </div>
      <p className="t-label tabular-nums">Terbanyak {Math.max(0, ...trend.map(sum))} ulasan per batang</p>
      <div aria-hidden="true" className="flex h-36 items-end gap-0.5 border-b border-border">
        {trend.map((b) => (
          <div key={b.from} data-tip={describe(b)} className="flex h-full min-w-0 flex-1 flex-col-reverse items-center gap-0.5 hover:bg-muted">
            {KINDS.map(
              (k) =>
                b[k.key] > 0 && (
                  <span key={k.key} className={cn("w-full max-w-6 last:rounded-t", k.fill)} style={{ height: `${(b[k.key] / max) * 100}%` }} />
                ),
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-between text-sm text-muted-foreground tabular-nums">
        <span>{day(trend[0]!.from)}</span>
        <span>{day(trend.at(-1)!.to)}</span>
      </div>
      {/* The same numbers as text, for screen readers. */}
      <ul className="sr-only">
        {trend.filter((b) => sum(b) > 0).map((b) => (
          <li key={b.from}>{describe(b)}</li>
        ))}
      </ul>
    </section>
  );
}

export function ReviewsPage() {
  const { branchId } = useBranch();
  const [period, setPeriod] = useState<Period>("30");
  const summary = useQuery({
    queryKey: ["admin-reviews", branchId, period],
    enabled: !!branchId,
    refetchInterval: 60_000,
    queryFn: async () =>
      (await api.get<AdminReviewsResponse>("/admin/reviews", { params: { branch_id: branchId, days: period } })).data,
  });
  const swapX = useSwapX(Number(period));

  if (!branchId) return <p className="p-4 text-sm text-muted-foreground md:p-6">Pilih cabang…</p>;
  const data = summary.data;

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <div className="flex flex-col gap-2">
        <h1 className="t-headline">Ulasan</h1>
        <p className="text-muted-foreground">Penilaian customer atas pesanan yang sudah diterima. Positif, netral, dan negatif dihitung dari bintang.</p>
      </div>

      <Segmented
        label="Periode"
        className="w-full self-start sm:w-80"
        value={period}
        onChange={setPeriod}
        items={[
          { id: "7", label: "7 hari" },
          { id: "30", label: "30 hari" },
          { id: "90", label: "90 hari" },
        ]}
      />

      <div key={period} className="swap-in flex flex-col gap-5" style={{ "--swap-x": swapX } as CSSProperties}>
        {summary.isLoading && (
          <div className="space-y-3" role="status" aria-busy="true" aria-label="Memuat">
            <div className="skeleton h-24" />
            <div className="skeleton h-48" />
          </div>
        )}
        {summary.isError && (
          <p className="alert-box" role="alert">
            {data ? "Gagal memperbarui. Data di bawah mungkin sudah lama." : errorMessage(summary.error)}
          </p>
        )}
        {data && data.totals.count === 0 && (
          <div className="empty-state">
            <p className="t-title">Belum ada ulasan pada periode ini.</p>
            <p className="text-muted-foreground">Customer bisa memberi ulasan dari halaman pesanan setelah pesanan diterima.</p>
          </div>
        )}
        {data && data.totals.count > 0 && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric tone={1} icon={<IconStar />} label="Rata-rata" value={data.totals.average_rating?.toLocaleString("id-ID") ?? "-"} hint={`dari ${data.totals.count} ulasan`} />
              {[...KINDS].reverse().map((k) => (
                <Metric key={k.key} tone={k.tone} icon={<k.Icon />} label={k.label} value={data.totals[k.key]} hint={k.stars} />
              ))}
            </div>

            <Trend trend={data.trend} />

            <section className="flex flex-col gap-3">
              <h2 className="t-title">Ulasan negatif terbaru</h2>
              {data.latest_negative.length === 0 ? (
                <p className="notice">Tidak ada ulasan negatif pada periode ini.</p>
              ) : (
                <div className="card animate-rise overflow-hidden p-0 md:p-0">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Pesanan</th>
                        <th>Bintang</th>
                        <th>Komentar</th>
                        <th>Waktu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.latest_negative.map((r) => (
                        <tr key={r.order_id}>
                          <td data-primary>
                            <span className="whitespace-nowrap font-extrabold tracking-tight tabular-nums">{r.order_code}</span>
                          </td>
                          <td data-label="Bintang">
                            <span className={cn("pill", r.rating <= 2 ? "pill-danger" : "pill-warning")}>{r.rating} dari 5</span>
                          </td>
                          <td data-label="Komentar">
                            <span className="flex flex-col items-start gap-1">
                              {r.comment ? (
                                <span className="max-w-prose whitespace-pre-line break-words">{r.comment}</span>
                              ) : (
                                <span className="text-muted-foreground">Tanpa komentar</span>
                              )}
                              {/* Listed despite a good rating only because of this. */}
                              {r.rating > 2 && <span className="t-label">Komentar terbaca negatif oleh model</span>}
                            </span>
                          </td>
                          <td data-label="Waktu" className="whitespace-nowrap tabular-nums">
                            {dateTime(r.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
