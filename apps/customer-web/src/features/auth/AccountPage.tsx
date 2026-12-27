import { Link } from "react-router-dom";
import { ThemePicker } from "@2m/ui";
import { useAuth } from "../../lib/auth";
import { IconChat, IconChevron, IconHelp, IconLogout, IconReceipt } from "../../components/Icons";

export function AccountPage() {
  const { user, logout } = useAuth();

  return (
    <main className="app-main">
      <section className="card flex animate-rise items-center gap-4 md:gap-5">
        <span className="avatar size-16 text-2xl md:size-20 md:text-3xl">{user?.name.charAt(0)}</span>
        <div className="min-w-0">
          {/* truncate clips at the line box; the bottom padding keeps descenders (g, y, p) inside it. */}
          <h1 className="t-headline truncate pb-[0.14em] capitalize">{user?.name}</h1>
          <p className="t-label mt-1 tabular-nums">{user?.phone}</p>
        </div>
      </section>

      <section aria-labelledby="theme-heading" className="card flex animate-rise flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id="theme-heading" className="t-title">
          Tampilan
        </h2>
        <ThemePicker className="sm:w-96" />
      </section>

      <nav aria-label="Menu akun" className="list animate-rise">
        <Link to="/orders" className="list-row font-semibold">
          <span className="ichip" data-tone="1">
            <IconReceipt />
          </span>
          <span className="flex-1">Pesanan saya</span>
          <IconChevron className="row-arrow" />
        </Link>
        <Link to="/chat" className="list-row font-semibold">
          <span className="ichip" data-tone="3">
            <IconChat />
          </span>
          <span className="flex-1">Chat toko</span>
          <IconChevron className="row-arrow" />
        </Link>
        <Link to="/bantuan" className="list-row font-semibold">
          <span className="ichip" data-tone="5">
            <IconHelp />
          </span>
          <span className="flex-1">Panduan belanja</span>
          <IconChevron className="row-arrow" />
        </Link>
        <button type="button" onClick={() => void logout()} className="list-row font-semibold text-destructive">
          <span className="ichip" data-tone="2">
            <IconLogout />
          </span>
          <span className="flex-1">Keluar</span>
        </button>
      </nav>
    </main>
  );
}
