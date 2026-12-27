import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { FaArrowRight, FaBoxOpen, FaCommentDots, FaHistory, FaMotorcycle, FaQuestion, FaWallet } from "react-icons/fa";
import { reducedMotion } from "@2m/ui";
import { BalanceAmount } from "@/features/balance/BalanceAmount";
import { unreadIn, useChatThreads } from "@/features/chat/hooks";
import { WelcomeCard } from "@/features/help/WelcomeCard";
import { useSession } from "@/features/session/session";
import { ErrorCard, LoadingBlock, Skeleton } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { WakingNotice } from "@/components/WakingNotice";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useJobs, useMe, useOrders, useSetCourierStatus } from "./hooks";
import { OrderCard } from "./OrderCard";
import { LoggedOutDashboard } from "./LoggedOutDashboard";
import { JobList } from "./JobList";

const STATUS_TITLE: Record<string, string> = {
  IDLE: "Siap menerima order",
  DELIVERING: "Sedang mengantar",
  OFFLINE: "Anda offline",
};

// One line under the title: what the status means right now, with a count when there is one.
function statusHint(status: string, jobCount: number | undefined, activeCount: number): string {
  if (status === "IDLE") {
    if (jobCount === undefined) return "Ambil order yang tersedia di bawah";
    return jobCount > 0 ? `${jobCount} order menunggu di bawah` : "Belum ada order masuk";
  }
  if (status === "DELIVERING") {
    return activeCount > 0 ? `Selesaikan ${activeCount} pesanan dulu sebelum berhenti` : "Selesaikan pesanan dulu sebelum berhenti";
  }
  return "Mulai bekerja agar order masuk";
}

function greeting(hour: number): string {
  if (hour < 11) return "Selamat pagi";
  if (hour < 15) return "Selamat siang";
  if (hour < 18) return "Selamat sore";
  return "Selamat malam";
}

function BalanceBar() {
  return (
    <Link to="/balance" className="card card-link flex items-center gap-3 py-3.5">
      <span className="ichip size-11" data-tone="3">
        <FaWallet aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="font-bold">Saldo keuntungan</p>
        <p className="t-label mt-0.5 truncate">Tarik tunai di toko</p>
      </div>
      <BalanceAmount className="text-lg" />
      <FaArrowRight aria-hidden="true" className="row-arrow text-xs" />
    </Link>
  );
}

interface TileProps {
  tone: 1 | 2 | 3 | 4 | 5;
  icon: ReactNode;
  title: string;
  hint: string;
  to?: string;
  onClick?: () => void;
  badge?: number;
}

function Tile({ tone, icon, title, hint, to, onClick, badge = 0 }: TileProps) {
  const body = (
    <>
      <span className="ichip" aria-hidden="true">
        {icon}
      </span>
      {badge > 0 && <span className="count-badge right-2.5 top-2 z-[1] ring-2 ring-surface">{badge}</span>}
      <span className="mt-9 font-extrabold leading-tight tracking-tight">{title}</span>
      <span className="text-xs font-semibold text-muted-foreground">{hint}</span>
    </>
  );
  if (to) {
    return (
      <Link to={to} data-tone={tone} className="metric">
        {body}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={!onClick} data-tone={tone} className="metric">
      {body}
    </button>
  );
}

export function HomePage() {
  const { user, loading } = useSession();
  const { notify } = useToast();
  const sessionReady = !loading && user !== null;
  const me = useMe(sessionReady);
  const orders = useOrders(sessionReady);
  const setStatus = useSetCourierStatus();
  const status = me.data?.status;
  const delivering = status === "DELIVERING";
  const idle = status === "IDLE";
  const jobs = useJobs(sessionReady && idle);
  const adminUnread = unreadIn(useChatThreads(sessionReady).data, "courier_admin");

  const toggleStatus = () => {
    if (!status || delivering) return;
    const next = status === "OFFLINE" ? "IDLE" : "OFFLINE";
    setStatus.mutate(next, {
      onSuccess: () => notify("success", next === "IDLE" ? "Anda sekarang siap menerima pesanan." : "Anda sekarang offline."),
      onError: (err) => notify("error", errorMessage(err)),
    });
  };

  if (loading) {
    return (
      <main aria-busy="true" aria-label="Memuat sesi" className="app-main">
        <WakingNotice />
        <Skeleton className="h-16" />
        <Skeleton className="h-40" />
      </main>
    );
  }

  if (!user) return <LoggedOutDashboard />;

  const active = orders.data?.active ?? [];
  const firstActive = active[0];
  const jobCount = jobs.data?.jobs.length ?? 0;

  return (
    <>
      <header className="app-header">
        <Link to="/profile" aria-label="Buka profil" className="avatar size-11 text-lg transition-transform duration-100 active:scale-95">
          {user.name.trim().charAt(0)}
        </Link>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="t-label">{greeting(new Date().getHours())}</p>
          <h1 className="truncate font-extrabold capitalize tracking-tight">{user.name}</h1>
        </div>
        <Link to="/bantuan" aria-label="Panduan kurir" className="icon-btn">
          <FaQuestion aria-hidden="true" className="text-sm" />
        </Link>
      </header>

      <main className="app-main">
        <section className="panel-ink flex animate-rise flex-col gap-4 p-4 pt-5" aria-label="Status kerja" aria-live="polite">
          <div className="min-w-0">
            <p className="flex items-center gap-2.5">
              {status && <span className="status-dot" data-status={status} aria-hidden="true" />}
              <span className="t-title truncate text-xl">{status ? (STATUS_TITLE[status] ?? status) : "Memuat status…"}</span>
            </p>
            {status && (
              <p className="mt-1 pl-[1.125rem] text-sm text-rail-muted">
                {statusHint(status, jobs.data ? jobCount : undefined, active.length)}
              </p>
            )}
          </div>
          {status && !delivering && (
            <button
              type="button"
              disabled={setStatus.isPending}
              onClick={toggleStatus}
              className={cn("btn btn-lg btn-block", idle ? "btn-invert-outline" : "btn-invert")}
            >
              {setStatus.isPending ? "Memproses…" : idle ? "Berhenti bekerja" : "Mulai bekerja"}
            </button>
          )}
          {delivering && firstActive && (
            <Link to={`/orders/${firstActive.id}`} className="btn btn-lg btn-block btn-invert-outline">
              Lihat pesanan aktif
              <FaArrowRight aria-hidden="true" className="text-sm" />
            </Link>
          )}
        </section>
        {setStatus.isError && <p role="alert" className="alert-box">{errorMessage(setStatus.error)}</p>}

        <WelcomeCard />

        <BalanceBar />

        <section aria-labelledby="services-heading" className="flex flex-col gap-3">
          <div className="section-head">
            <h2 id="services-heading" className="t-title">
              Layanan
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Tile
              tone={5}
              icon={<FaBoxOpen />}
              title="Order tersedia"
              hint={idle ? `${jobCount} order menunggu` : "Mulai bekerja dulu"}
              onClick={idle ? () => document.getElementById("available-jobs")?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth" }) : undefined}
            />
            <Tile
              tone={1}
              icon={<FaMotorcycle />}
              title="Pesanan aktif"
              hint={active.length > 0 ? `${active.length} sedang berjalan` : "Belum ada pesanan"}
              to={firstActive ? `/orders/${firstActive.id}` : undefined}
            />
            <Tile tone={4} icon={<FaHistory />} title="Riwayat" hint="10 terakhir selesai" to="/history" />
            <Tile tone={3} icon={<FaCommentDots />} title="Chat admin" hint="Tanya admin cabang" to="/chat/admin" badge={adminUnread} />
          </div>
        </section>

        {orders.isLoading && <LoadingBlock rows={1} />}
        {orders.isError && <ErrorCard message={errorMessage(orders.error)} onRetry={() => void orders.refetch()} />}

        {delivering && (
          <section className="flex flex-col gap-3" aria-labelledby="current-orders-heading">
            <div className="section-head">
              <h2 id="current-orders-heading" className="t-title">
                Pesanan saat ini
              </h2>
              <span className="t-label tabular-nums">{active.length}</span>
            </div>
            {active.map((o, i) => (
              <OrderCard key={o.id} order={o} index={i} />
            ))}
          </section>
        )}

        {idle && (
          <section id="available-jobs" className="flex scroll-mt-20 flex-col gap-3" aria-labelledby="available-jobs-heading">
            <div className="section-head">
              <h2 id="available-jobs-heading" className="t-title">
                Order tersedia
              </h2>
              <span className="t-label tabular-nums">{jobCount}</span>
            </div>
            <JobList />
          </section>
        )}
      </main>
    </>
  );
}
