import { Suspense, useEffect, useRef } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { ErrorBoundary, lazyPage, preloadPages, Tooltips, usePageMotion } from "@2m/ui";
import { BottomNav, TAB_PATHS } from "@/components/BottomNav";
import { LoadingBlock } from "@/components/ui/feedback";
import { LoginPage } from "@/features/session/LoginPage";
import { HomePage } from "@/features/tasks/HomePage";
import { useMe, useOrders } from "@/features/tasks/hooks";
import { useForegroundPings, useWakeLock } from "@/tracking";
import { usePwaUpdate } from "@/pwa";
import { FaSyncAlt } from "react-icons/fa";
import { useSession } from "@/features/session/session";

// Home and sign-in come with the app; the other pages have their own files, fetched while the phone is idle. The service
// worker keeps all of them, so they also open without a signal.
const BalancePage = lazyPage(async () => (await import("@/features/balance/BalancePage")).BalancePage);
const ProfilePage = lazyPage(async () => (await import("@/features/session/ProfilePage")).ProfilePage);
const ChatListPage = lazyPage(async () => (await import("@/features/chat/ChatListPage")).ChatListPage);
const AdminChatPage = lazyPage(async () => (await import("@/features/chat/ChatRoom")).AdminChatPage);
const ChatRoomPage = lazyPage(async () => (await import("@/features/chat/ChatRoom")).ChatRoomPage);
const HelpPage = lazyPage(async () => (await import("@/features/help/HelpPage")).HelpPage);
const HistoryPage = lazyPage(async () => (await import("@/features/tasks/HistoryPage")).HistoryPage);
const OrderDetailPage = lazyPage(async () => (await import("@/features/tasks/OrderDetailPage")).OrderDetailPage);

function UpdateBanner({ onDelivery }: { onDelivery: boolean }) {
  const { available, updating, applyUpdate } = usePwaUpdate();
  if (!available) return null;
  // A reload mid-delivery could drop a proof photo that has not been sent yet, so the update waits.
  // No dead button in the meantime: the sentence says when it becomes possible.
  if (onDelivery) {
    return (
      <p role="status" className="notice mx-4 mt-3">
        Versi baru tersedia. Tombol Perbarui muncul setelah pengantaran selesai.
      </p>
    );
  }
  return (
    <div role="status" className="notice mx-4 mt-3 flex items-center justify-between gap-3">
      <span>Versi baru tersedia.</span>
      <button type="button" disabled={updating} onClick={applyUpdate} className="btn btn-primary shrink-0">
        <FaSyncAlt aria-hidden="true" className={updating ? "animate-spin motion-reduce:animate-none" : undefined} />
        {updating ? "Memperbarui…" : "Perbarui"}
      </button>
    </div>
  );
}

function Shell() {
  const { loading, user } = useSession();
  const { pathname } = useLocation();
  const sessionReady = !loading && user !== null;
  const me = useMe(sessionReady);
  const orders = useOrders(sessionReady);
  const active = orders.data?.active.find((o) => o.status === "ON_DELIVERY" || o.status === "ASSIGNED");
  const hasOnDelivery = orders.data?.active.some((o) => o.status === "ON_DELIVERY") ?? false;
  const onDelivery = me.data?.status === "DELIVERING" || hasOnDelivery;
  const showNav = user !== null && TAB_PATHS.includes(pathname);
  const action = useNavigationType();
  const page = useRef<HTMLDivElement>(null);
  // Tabs slide the way the dock reads; other pages come in from the right and leave to it.
  usePageMotion(page, pathname, (from) => {
    const back = action === "POP";
    const [a, b] = [TAB_PATHS.indexOf(from), TAB_PATHS.indexOf(pathname)];
    return { x: 16 * (a >= 0 && b >= 0 ? Math.sign(b - a) : back ? -1 : 1), toTop: !back };
  });

  useForegroundPings(me.data?.status, active?.id, active?.status === "ON_DELIVERY");
  useWakeLock(hasOnDelivery);

  return (
    <div className={showNav ? "app-shell" : "app-shell-plain"}>
      <UpdateBanner onDelivery={onDelivery} />
      <div ref={page} className="flex min-w-0 flex-1 flex-col">
        <ErrorBoundary resetKey={pathname} detail="Coba lagi. Kalau masih gagal, tutup lalu buka lagi aplikasinya.">
          <Suspense
            fallback={
              <div className="app-main">
                <LoadingBlock rows={3} />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </div>
      {showNav && <BottomNav />}
    </div>
  );
}

export function App() {
  useEffect(preloadPages, []);
  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<Shell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/balance" element={<BalancePage />} />
          <Route path="/bantuan" element={<HelpPage />} />
          <Route path="/chat" element={<ChatListPage />} />
          <Route path="/chat/admin" element={<AdminChatPage />} />
          <Route path="/chat/:threadId" element={<ChatRoomPage />} />
          <Route path="/orders/:id" element={<OrderDetailPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Tooltips />
    </>
  );
}
