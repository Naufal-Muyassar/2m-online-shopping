import { useEffect, type ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation, useMatch } from "react-router-dom";
import { LogoMark } from "@2m/brand";
import { useAuth } from "../lib/auth";
import { useBranches, useCart, useChatThreads } from "../lib/queries";
import { cn } from "../lib/utils";
import { IconCart, IconChat, IconChevron, IconHelp, IconReceipt, IconSearch, IconStore, IconUser } from "../components/Icons";
import { PageSkeleton } from "../components/States";
import { AssistantFab } from "../features/assistant/AssistantFab";
import { CartBar } from "../features/cart/CartBar";

function CartCount({ branchId, className }: { branchId: string; className?: string }) {
  const { data } = useCart(branchId);
  const count = data?.items.reduce((n, i) => n + i.qty, 0) ?? 0;
  if (count <= 0) return null;
  return <span className={cn("count-badge", className)}>{count}</span>;
}

function ChatCount({ className }: { className?: string }) {
  const { data } = useChatThreads("customer_admin");
  const count = data?.reduce((n, t) => n + t.unread_count, 0) ?? 0;
  if (count <= 0) return null;
  return <span className={cn("count-badge", className)}>{count}</span>;
}

interface Tab {
  key: string;
  to: string;
  label: string;
  icon: ReactNode;
  active: boolean;
  // Rendered twice: over the icon in the phone tab bar, inline in the desktop header.
  badge?: (className: string) => ReactNode;
}

const LAST_BRANCH_KEY = "2m.last_branch";
const BADGE_ON_ICON = "left-1/2 top-1.5 ml-2 ring-2 ring-surface";
const BADGE_INLINE = "static";

export const CATALOG_SEARCH_ID = "catalog-search";

export function Layout() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const urlBranchId = useMatch("/b/:branchId/*")?.params.branchId;
  const onCatalog = useMatch({ path: "/b/:branchId", end: true }) !== null;
  const inChatRoom = useMatch("/chat/:threadId") !== null;
  const inAssistant = useMatch("/asisten") !== null;
  // Hidden where the page's own primary button sits low on a phone screen (cart, checkout, payment).
  const showFab = !/^\/(b\/[^/]+\/(cart|checkout|address)|mock-pay\/)/.test(pathname);

  // Pages outside /b/:branchId (orders, order detail) keep the Katalog and Keranjang tabs of the last visited branch.
  useEffect(() => {
    if (urlBranchId) localStorage.setItem(LAST_BRANCH_KEY, urlBranchId);
  }, [urlBranchId]);
  const branchId = urlBranchId ?? localStorage.getItem(LAST_BRANCH_KEY) ?? undefined;
  const branch = useBranches().data?.find((b) => b.id === branchId);

  if (inChatRoom || inAssistant) return <Outlet />;

  const catalogTo = branchId ? `/b/${branchId}` : "/";
  const tabs: Tab[] = [{ key: "catalog", to: catalogTo, label: "Katalog", icon: <IconStore />, active: pathname === catalogTo || pathname.startsWith(`${catalogTo}/p/`) }];
  if (user) {
    if (branchId) {
      tabs.push({
        key: "cart",
        to: `/b/${branchId}/cart`,
        label: "Keranjang",
        icon: <IconCart />,
        active: pathname === `/b/${branchId}/cart`,
        badge: (className) => <CartCount branchId={branchId} className={className} />,
      });
    }
    tabs.push(
      { key: "orders", to: "/orders", label: "Pesanan", icon: <IconReceipt />, active: pathname.startsWith("/orders") },
      {
        key: "chat",
        to: "/chat",
        label: "Chat",
        icon: <IconChat />,
        active: pathname === "/chat",
        badge: (className) => <ChatCount className={className} />,
      },
      { key: "account", to: "/account", label: "Akun", icon: <IconUser />, active: pathname === "/account" },
    );
  } else {
    tabs.push({ key: "login", to: "/login", label: "Masuk", icon: <IconUser />, active: false });
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="topbar mx-auto w-[calc(100%-1.25rem)] max-w-[68rem] gap-2 lg:w-[calc(100%-4rem)]">
        <Link
          to="/"
          aria-label="Ganti cabang"
          className="group flex min-w-0 items-center gap-2.5 rounded-full pr-3 transition-colors duration-150 hover:bg-primary-surface/60"
        >
          <LogoMark className="size-11 shrink-0" />
          <span className="min-w-0 leading-tight">
            <span className="block text-xs font-semibold text-muted-foreground">Belanja di</span>
            <span className="flex items-center gap-1 font-extrabold tracking-tight">
              <span className="truncate">{branch?.name ?? "2M Sembako"}</span>
              <IconChevron className="shrink-0 rotate-90 text-sm text-primary transition-transform duration-200 ease-settle group-hover:translate-y-0.5" />
            </span>
          </span>
        </Link>

        <nav aria-label="Navigasi utama" className="ml-auto hidden items-center gap-0.5 md:flex">
          {tabs.map((t) => (
            <Link key={t.key} to={t.to} aria-current={t.active ? "page" : undefined} className="nav-link px-2.5 lg:px-3">
              <span className="hidden text-lg lg:block">{t.icon}</span>
              {t.label}
              {t.badge?.(BADGE_INLINE)}
            </Link>
          ))}
          <Link to="/bantuan" aria-current={pathname === "/bantuan" ? "page" : undefined} className="nav-link px-2.5 lg:px-3">
            <span className="hidden text-lg lg:block">
              <IconHelp />
            </span>
            Bantuan
          </Link>
        </nav>

        {/* The phone tab bar is full at five, so help sits in the header there. */}
        <div className="ml-auto flex shrink-0 gap-2 md:hidden">
          {onCatalog && (
            <button
              type="button"
              aria-label="Cari produk"
              onClick={() => document.getElementById(CATALOG_SEARCH_ID)?.focus()}
              className="icon-btn"
            >
              <IconSearch />
            </button>
          )}
          <Link to="/bantuan" aria-label="Bantuan" aria-current={pathname === "/bantuan" ? "page" : undefined} className="icon-btn">
            <IconHelp />
          </Link>
        </div>
      </header>

      <div
        className={cn(
          "mx-auto flex w-full max-w-6xl flex-1 flex-col md:px-4",
          // Room under the last row so the floating assistant button never covers it.
          showFab
            ? "pb-[calc(var(--nav-height)+5.75rem+env(safe-area-inset-bottom))] md:pb-28"
            : "pb-[calc(var(--nav-height)+1.5rem+env(safe-area-inset-bottom))] md:pb-10",
        )}
      >
        <Outlet />
      </div>

      {onCatalog && user && branchId && <CartBar branchId={branchId} />}
      {showFab && <AssistantFab />}

      <nav className="tab-bar md:hidden" aria-label="Navigasi utama">
        <div className="tab-bar-inner">
          {tabs.map((t) => (
            <Link key={t.key} to={t.to} aria-current={t.active ? "page" : undefined} className="tab-bar-item">
              <span className="tab-bar-icon">{t.icon}</span>
              {t.label}
              {t.badge?.(BADGE_ON_ICON)}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageSkeleton />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return <Outlet />;
}
