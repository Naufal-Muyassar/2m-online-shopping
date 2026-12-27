import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FaArrowRight, FaCommentDots, FaHistory, FaIdCard, FaPhone, FaQuestionCircle, FaSignInAlt, FaSignOutAlt, FaUser, FaWallet } from "react-icons/fa";
import { ThemePicker } from "@2m/ui";
import { BalanceAmount } from "@/features/balance/BalanceAmount";
import { useSession } from "./session";


function InfoRow({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="list-row">
      <span className="ichip text-base">{icon}</span>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="t-label">{label}</p>
        <p className="mt-0.5 truncate font-semibold tabular-nums">{value}</p>
      </div>
    </div>
  );
}

function LinkRow({ to, tone, icon, label, value }: { to: string; tone: 1 | 2 | 3 | 4 | 5; icon: ReactNode; label: string; value?: ReactNode }) {
  return (
    <Link to={to} className="list-row font-semibold">
      <span className="ichip text-base" data-tone={tone}>
        {icon}
      </span>
      <span className="flex-1">{label}</span>
      {value}
      <FaArrowRight aria-hidden="true" className="row-arrow text-xs" />
    </Link>
  );
}

export function ProfilePage() {
  const { user, loading, logout } = useSession();
  const navigate = useNavigate();

  const handleSessionAction = async () => {
    if (!user) {
      navigate("/login");
      return;
    }
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <>
      <section
        aria-label="Foto profil"
        className="panel-ink mx-3 mt-[calc(0.625rem+env(safe-area-inset-top))] flex animate-rise items-center gap-4 px-5 py-6"
      >
        <div className="flex size-20 shrink-0 items-center justify-center rounded-full bg-rail-foreground text-3xl font-extrabold uppercase text-rail">
          {user?.name ? user.name.trim().charAt(0) : <FaUser aria-hidden="true" />}
        </div>
        <div className="min-w-0">
          <h1 className="t-headline truncate capitalize">{user?.name ?? "Pengguna"}</h1>
          {user?.phone && <p className="t-label mt-1.5 tabular-nums">{user.phone}</p>}
        </div>
      </section>

      <main className="app-main">
        <nav aria-label="Menu profil" className="list">
          <LinkRow to="/history" tone={4} icon={<FaHistory aria-hidden="true" />} label="Riwayat pengantaran" />
          <LinkRow to="/chat/admin" tone={3} icon={<FaCommentDots aria-hidden="true" />} label="Chat admin" />
          {user && <LinkRow to="/balance" tone={1} icon={<FaWallet aria-hidden="true" />} label="Saldo keuntungan" value={<BalanceAmount />} />}
          <LinkRow to="/bantuan" tone={5} icon={<FaQuestionCircle aria-hidden="true" />} label="Panduan kurir" />
        </nav>
        <section aria-labelledby="theme-heading" className="card flex flex-col gap-3">
          <h2 id="theme-heading" className="t-title">
            Tampilan
          </h2>
          <ThemePicker />
        </section>
        <div className="list">
          <InfoRow icon={<FaIdCard aria-hidden="true" />} label="ID" value={user?.id ?? "Belum tersedia"} />
          <InfoRow icon={<FaPhone aria-hidden="true" />} label="No. Telp" value={user?.phone ?? "Belum tersedia"} />
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleSessionAction()}
          className={`btn btn-lg btn-block ${user ? "btn-danger-quiet" : "btn-primary"}`}
        >
          {user ? <FaSignOutAlt aria-hidden="true" /> : <FaSignInAlt aria-hidden="true" />}
          {loading ? "Memuat…" : user ? "Keluar" : "Masuk"}
        </button>
      </main>
    </>
  );
}
