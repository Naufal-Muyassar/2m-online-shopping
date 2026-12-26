import { useRef, useState, type ComponentType, type SVGProps } from "react";
import { BrandLoader, BrandLockup, LogoMark } from "@2m/brand";
import {
  IconBoard,
  IconCash,
  IconChat,
  IconClipboard,
  IconHelp,
  IconLogout,
  IconRefund,
  IconSearch,
  IconSettings,
  IconSidebar,
  IconStar,
  IconStore,
  IconTruck,
  IconWallet,
} from "../components/Icons";
import { Select } from "../components/Select";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useThumb } from "../components/Segmented";
import { WakingNotice } from "../components/WakingNotice";
import { useAuth } from "../lib/auth";
import { cn } from "../lib/utils";
import { LoginPage } from "../features/auth/LoginPage";
import { BranchProvider, useBranch } from "../features/branch-config/BranchProvider";
import { ConfigPage } from "../features/branch-config/ConfigPage";
import { useUnreadChats } from "../features/chat/hooks";
import { MessagesPage, type InboxChannel } from "../features/chat/MessagesPage";
import { BalanceTab } from "../features/couriers/BalanceTab";
import { CouriersTab } from "../features/couriers/CouriersTab";
import { HelpPage } from "../features/help/HelpPage";
import { WelcomeDialog } from "../features/help/WelcomeDialog";
import { LiveBoard } from "../features/live-board/LiveBoard";
import { RefundsPage, useRefunds } from "../features/refunds/RefundsPage";
import { ReviewsPage } from "../features/reviews/ReviewsPage";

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
                  title={soon ? `${label} (segera)` : collapsed ? label : undefined}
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
          <button type="button" className="icon-btn size-9 shrink-0 bg-surface text-base" aria-label="Keluar" title="Keluar" onClick={() => void logout()}>
            <IconLogout />
          </button>
        </div>
      </nav>

      <nav aria-label="Navigasi utama" className="tab-bar z-[700] md:hidden">
        <div className="tab-bar-inner">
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
            title={collapsed ? "Lebarkan menu" : "Ciutkan menu"}
            aria-expanded={!collapsed}
            onClick={toggle}
          >
            <IconSidebar />
          </button>
          {tab === "board" && (
            <div className="relative order-last w-full sm:order-none sm:w-auto sm:min-w-56 sm:flex-1 md:max-w-sm">
              <IconSearch className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kode order atau penerima…"
                aria-label="Cari order"
                className="field rounded-full border-transparent bg-background pl-11"
              />
            </div>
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
            <button type="button" className="icon-btn md:hidden" aria-label="Keluar" title="Keluar" onClick={() => void logout()}>
              <IconLogout />
            </button>
          </div>
        </header>
        <main className="min-w-0 flex-1">
          <ErrorBoundary key={tab}>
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
          </ErrorBoundary>
        </main>
      </div>
      {tab !== "help" && <WelcomeDialog onOpenGuide={() => setTab("help")} />}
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

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <PageSkeleton />;
  if (!user) return <LoginPage />;
  return (
    <BranchProvider>
      <Shell />
    </BranchProvider>
  );
}
