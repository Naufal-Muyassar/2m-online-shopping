import { Link } from "react-router-dom";
import { Logo } from "@2m/brand";
import { useBranches } from "../../lib/queries";
import { IconChevron, IconStore } from "../../components/Icons";
import { EmptyState, ErrorCard, rise } from "../../components/States";
import { WakingNotice } from "../../components/WakingNotice";
import { WelcomeCard } from "../help/WelcomeCard";

export function BranchPicker() {
  const { data, isLoading, isError } = useBranches();
  return (
    <main className="app-main gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start lg:gap-14 lg:pt-14">
      <div className="flex animate-rise flex-col items-start gap-5 pt-2 lg:sticky lg:top-32">
        <Logo className="size-24 lg:size-32" />
        <div>
          <h1 className="t-display">Pilih cabang</h1>
          <p className="mt-3 max-w-md text-muted-foreground">Stok, harga, dan ongkir mengikuti cabang yang Anda pilih.</p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {isLoading && (
          <div className="space-y-3" aria-busy="true" aria-label="Memuat">
            <WakingNotice />
            <div className="skeleton h-[5.5rem] rounded-xl" />
            <div className="skeleton h-[5.5rem] rounded-xl" />
          </div>
        )}
        {isError && <ErrorCard message="Gagal memuat cabang." />}
        {data && data.length === 0 && (
          <EmptyState icon={<IconStore />} title="Belum ada cabang yang buka.">
            <p>Cabang muncul di sini setelah toko mengaktifkan belanja online.</p>
          </EmptyState>
        )}
        {data && data.length > 0 && (
          <ul className="flex flex-col gap-3">
            {data.map((b, i) => (
              <li key={b.id} className="animate-rise" style={rise(i)}>
                <Link to={`/b/${b.id}`} className="card card-link flex items-center gap-4">
                  <span className="ichip size-14 text-[1.625rem]" data-tone={(i % 5) + 1}>
                    <IconStore />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-extrabold tracking-tight">{b.name}</span>
                    <span className="mt-0.5 block text-sm text-muted-foreground">Jangkauan {(b.service_radius_m / 1000).toFixed(1)} km</span>
                  </span>
                  <IconChevron className="row-arrow text-xl" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <WelcomeCard />
      </div>
    </main>
  );
}
