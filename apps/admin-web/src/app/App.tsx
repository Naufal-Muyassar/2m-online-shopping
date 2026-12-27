import { Suspense, useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import { BrandLoader, BrandLockup, LogoMark } from "@2m/brand";
import { ErrorBoundary, lazyPage, preloadPages, SearchField, Select, ThemeButton, Tooltips, usePageMotion, useThumb } from "@2m/ui";
import {
  IconBoard,
  IconCash,
  IconChat,
  IconClipboard,
  IconHelp,
  IconLogout,
  IconRefund,
  IconSettings,
  IconSidebar,
  IconStar,
  IconStore,
  IconTruck,
  IconWallet,
} from "../components/Icons";
import { WakingNotice } from "../components/WakingNotice";
import { useAuth } from "../lib/auth";
import { cn } from "../lib/utils";
import { LoginPage } from "../features/auth/LoginPage";
import { BranchProvider, useBranch } from "../features/branch-config/BranchProvider";
import { useUnreadChats } from "../features/chat/hooks";
import type { InboxChannel } from "../features/chat/MessagesPage";
import { guideSeen, WelcomeDialog } from "../features/help/WelcomeDialog";
import { useRefunds } from "../features/refunds/hooks";

// Each tab has its own file; the rest arrive while the browser is idle, so a click never waits for one.
const LiveBoard = lazyPage(async () => (await import("../features/live-board/LiveBoard")).LiveBoard);
const CouriersTab = lazyPage(async () => (await import("../features/couriers/CouriersTab")).CouriersTab);
const BalanceTab = lazyPage(async () => (await import("../features/couriers/BalanceTab")).BalanceTab);
const RefundsPage = lazyPage(async () => (await import("../features/refunds/RefundsPage")).RefundsPage);
const ReviewsPage = lazyPage(async () => (await import("../features/reviews/ReviewsPage")).ReviewsPage);
const ConfigPage = lazyPage(async () => (await import("../features/branch-config/ConfigPage")).ConfigPage);
const HelpPage = lazyPage(async () => (await import("../features/help/HelpPage")).HelpPage);
const MessagesPage = lazyPage(async () => (await import("../features/chat/MessagesPage")).MessagesPage);

type TabId = "board" | "couriers" | "balance" | "refunds" | "reviews" | "messages" | "short-pick" | "cash" | "config" | "help";

const HELP_PATH = "/bantuan";

interface Tab {
  id: TabId;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  soon?: boolean;
}

// The sidebar's groups, in the order of a day at the branch.
const GROUPS: { name: string; tabs: Tab[] }[] = [
  {
    name: "Pesanan",
    tabs: [
      { id: "board", label: "Tracking", Icon: IconBoard },
      { id: "messages", label: "Pesan", Icon: IconChat },
      { id: "refunds", label: "Refund", Icon: IconRefund },
      { id: "reviews", label: "Ulasan", Icon: IconStar },
    ],
  },
  {
    name: "Kurir",
    tabs: [
      { id: "couriers", label: "Kurir", Icon: IconTruck },
      { id: "balance", label: "Saldo", Icon: IconWallet },
    ],
  },
  {
    name: "Toko",
    tabs: [
      { id: "config", label: "Config", Icon: IconSettings },
      { id: "short-pick", label: "Short Pick", Icon: IconClipboard, soon: true },
      { id: "cash", label: "Kas COD", Icon: IconCash, soon: true },
    ],
  },
];

const TAB_ORDER: TabId[] = [...GROUPS.flatMap((g) => g.tabs.map((t) => t.id)), "help"];
const PHONE_TABS = GROUPS.flatMap((g) => g.tabs).filter((t) => !t.soon);

const ROLE_LABELS: Record<string, string> = { super_admin: "Super admin", branch_admin: "Admin cabang" };

const SIDEBAR_KEY = "2m.admin_sidebar";

// Open by default where the live map keeps enough room beside it; after a click the browser remembers the choice.
function useSidebar() {
  const [collapsed, setCollapsed] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_KEY);
    return saved ? saved === "collapsed" : !window.matchMedia("(min-width: 1360px)").matches;
  });
  const toggle = () => {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? "open" : "collapsed");
    setCollapsed(!collapsed);
  };
  return { collapsed, toggle };
}

function Shell() {
  const { user, logout } = useAuth();
  const { branchId, branchName, branches, setBranchId } = useBranch();
  const [tab, showTab] = useState<TabId>(() => (window.location.pathname === HELP_PATH ? "help" : "board"));
  // Help is the only tab with its own address, so it can be linked to and survives a reload.
  const setTab = (next: TabId) => {
    showTab(next);
    window.history.replaceState(null, "", next === "help" ? HELP_PATH : "/");
  };
  const [search, setSearch] = useState("");
  const [inbox, setInbox] = useState<InboxChannel>("customer_admin");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [courierId, setCourierId] = useState<string | null>(null);
  const { collapsed, toggle } = useSidebar();
  const nav = useRef<HTMLDivElement>(null);
  const thumb = useThumb(nav, "[aria-current='page']", `${tab}:${collapsed}`);
  const phoneNav = useRef<HTMLDivElement>(null);
  const phoneThumb = useThumb(phoneNav, "[aria-current='page'] .tab-bar-icon", tab);
  // The new page follows the thumb: along the sidebar on a desktop, along the tab bar on a phone.
  const page = useRef<HTMLElement>(null);
  usePageMotion(page, tab, (from) => {
    const step = TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(from as TabId) ? 1 : -1;
    return window.matchMedia("(min-width: 768px)").matches ? { y: 12 * step, toTop: true } : { x: 16 * step, toTop: true };
  });
  const unread = useUnreadChats();
  const unreadTotal = unread.customer_admin + unread.courier_admin;
  // Refunds the customer already gave an account for: money the branch has to send now.
  const refundsToPay = (useRefunds("open", 60_000).data ?? []).filter((r) => r.status === "READY").length;

  const openCourierChat = (id: string) => {
    setInbox("courier_admin");
    setCourierId(id);
    setTab("messages");
  };

  const badgeOf = (id: TabId) => (id === "messages" ? unreadTotal : id === "refunds" ? refundsToPay : 0);

  return (
    <div className="flex min-h-dvh flex-col pb-[calc(var(--nav-height)+1.5rem)] md:flex-row md:pb-0">
      <nav aria-label="Navigasi utama" className="sidebar hidden md:flex" data-collapsed={collapsed}>
        <div className={cn("flex h-[4.5rem] shrink-0 items-center", collapsed ? "justify-center" : "px-4")}>
          {collapsed ? <LogoMark className="size-11" /> : <BrandLockup hint="Admin toko online" />}
        </div>
        <div ref={nav} className="side-nav no-scrollbar">
          <span aria-hidden="true" className="side-thumb" data-ready={thumb.ready} style={thumb.style} />
          {GROUPS.map((g) => (
            <div key={g.name} role="group" aria-label={g.name}>
              {collapsed ? <span aria-hidden="true" className="mx-3 my-2 block h-px bg-border first:hidden" /> : <p className="side-group">{g.name}</p>}
              {g.tabs.map(({ id, label, Icon, soon }) => (
                <button
                  key={id}
                  type="button"
                  disabled={soon}
                  data-tip={soon ? `${label} (segera)` : collapsed ? label : undefined}
                  data-tip-side="right"
                  aria-current={tab === id ? "page" : undefined}
                  onClick={() => setTab(id)}
                  className="side-link"
                >
                  <Icon />
                  <span className={collapsed ? "sr-only" : "flex-1 text-left"}>{label}</span>
                  {soon && !collapsed && <span className="pill">Segera</span>}
                  {badgeOf(id) > 0 && <span className={cn("count-badge", collapsed ? "right-1.5 top-1 ring-2 ring-surface" : "static")}>{badgeOf(id)}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className={cn("who gap-2", collapsed && "flex-col px-1.5")}>
          <span className="avatar size-9 text-sm" aria-hidden="true">
            {user?.name?.charAt(0)}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-bold">{user?.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{ROLE_LABELS[user?.role ?? ""]}</span>
            </span>
          )}
          <button type="button" className="icon-btn size-9 shrink-0 bg-surface text-base" aria-label="Keluar" data-tip="Keluar" onClick={() => void logout()}>
            <IconLogout />
          </button>
        </div>
      </nav>

      <nav aria-label="Navigasi utama" className="tab-bar z-[700] md:hidden">
        <div ref={phoneNav} className="tab-bar-inner">
          <span aria-hidden="true" className="nav-thumb" data-ready={phoneThumb.ready} style={phoneThumb.style} />
          {PHONE_TABS.map(({ id, label, Icon }) => (
            <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)} className="tab-bar-item">
              <span className="tab-bar-icon w-10">
                <Icon />
              </span>
              {label}
              {badgeOf(id) > 0 && <span className="count-badge left-1/2 top-1.5 ml-1 ring-2 ring-surface">{badgeOf(id)}</span>}
            </button>
          ))}
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="topbar z-[650] flex-wrap gap-2">
          <LogoMark className="size-11 shrink-0 md:hidden" />
          <button
            type="button"
            className="icon-btn hidden md:inline-flex"
            aria-label={collapsed ? "Lebarkan menu" : "Ciutkan menu"}
            data-tip={collapsed ? "Lebarkan menu" : "Ciutkan menu"}
            aria-expanded={!collapsed}
            onClick={toggle}
          >
            <IconSidebar />
          </button>
          {tab === "board" && (
            <SearchField
              value={search}
              onChange={setSearch}
              label="Cari order"
              placeholder="Cari kode order atau penerima…"
              className="order-last w-full sm:order-none sm:w-auto sm:min-w-56 sm:flex-1 md:max-w-sm"
              inputClassName="border-transparent bg-background"
            />
          )}
          <div className="ml-auto flex min-w-0 items-center gap-2 text-sm">
            {user?.role === "super_admin" ? (
              <Select
                label="Cabang"
                icon={<IconStore />}
                align="end"
                className="max-w-[11rem] sm:max-w-[16rem]"
                value={branchId ?? ""}
                options={branches.map((b) => ({ value: b.id, label: b.name, hint: b.is_active ? undefined : "Nonaktif" }))}
                onChange={(id) => {
                  setThreadId(null);
                  setCourierId(null);
                  setBranchId(id);
                }}
              />
            ) : (
              branchName && (
                <p className="flex min-w-0 items-center gap-2 px-2 font-bold">
                  <IconStore className="shrink-0 text-lg text-primary" />
                  <span className="truncate">{branchName}</span>
                </p>
              )
            )}
            <ThemeButton className="hidden sm:inline-flex" />
            <button
              type="button"
              aria-label="Bantuan"
              aria-pressed={tab === "help"}
              className="btn btn-soft shrink-0 px-3 aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:px-4"
              onClick={() => setTab("help")}
            >
              <IconHelp className="text-lg" />
              <span className="hidden sm:inline">Bantuan</span>
            </button>
            <button type="button" className="icon-btn md:hidden" aria-label="Keluar" data-tip="Keluar" onClick={() => void logout()}>
              <IconLogout />
            </button>
          </div>
        </header>
        <main ref={page} className="min-w-0 flex-1">
          <ErrorBoundary key={tab}>
            <Suspense fallback={<TabSkeleton />}>
              {tab === "board" && <LiveBoard search={search} />}
              {tab === "couriers" && <CouriersTab onOpenChat={openCourierChat} />}
              {tab === "balance" && <BalanceTab />}
              {tab === "refunds" && <RefundsPage />}
              {tab === "reviews" && <ReviewsPage />}
              {tab === "config" && <ConfigPage />}
              {tab === "help" && <HelpPage onOpen={setTab} />}
              {tab === "messages" && (
                <MessagesPage
                  channel={inbox}
                  threadId={threadId}
                  courierId={courierId}
                  onChannel={(channel) => {
                    setInbox(channel);
                    setThreadId(null);
                  }}
                  onThread={setThreadId}
                  onCourier={setCourierId}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      {tab !== "help" && <WelcomeDialog onOpenGuide={() => setTab("help")} />}
    </div>
  );
}

// Only seen when a tab is opened before its file has arrived.
function TabSkeleton() {
  return (
    <div className="flex flex-col gap-5 p-4 md:p-6" role="status" aria-busy="true" aria-label="Memuat">
      <div className="skeleton h-9 w-48" />
      <div className="skeleton h-14" />
      <div className="skeleton h-72 rounded-xl" />
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        <LogoMark className="size-16" />
        <BrandLoader label="Memuat…" />
        <WakingNotice />
      </div>
    </div>
  );
}

// The board is where a session starts, so on a browser that has been signed in before its file is fetched next to the
// session check, not after it. Anyone else sees the sign-in form first and does not wait for a map.
if (guideSeen() && window.location.pathname !== HELP_PATH) void LiveBoard.preload();

function Screen() {
  const { user, loading } = useAuth();
  if (loading) return <PageSkeleton />;
  if (!user) return <LoginPage />;
  return (
    <BranchProvider>
      <Shell />
    </BranchProvider>
  );
}

export function App() {
  useEffect(preloadPages, []);
  return (
    <>
      <Screen />
      <Tooltips />
    </>
  );
}
