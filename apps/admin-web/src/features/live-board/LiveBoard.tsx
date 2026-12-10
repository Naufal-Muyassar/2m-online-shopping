import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  TERMINAL_STATUSES,
  formatIDR,
  type AdminCouriersResponse,
  type AdminOrder,
  type AdminOrdersResponse,
  type ChatOpenRequest,
  type MetaConfigResponse,
} from "@2m/shared";
import { DatePicker, toIsoDate } from "../../components/DatePicker";
import { Dialog } from "../../components/Dialog";
import { Select } from "../../components/Select";
import { Segmented, useSwapX } from "../../components/Segmented";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useToast } from "../../lib/toast";
import { cn } from "../../lib/utils";
import { useBranch } from "../branch-config/BranchProvider";
import { OpenedChat } from "../chat/OpenedChat";
import { useBranchCouriers } from "../couriers/hooks";
import { BOARD_COLUMNS, BOARD_POLL_MS, COLUMN_LABELS, COLUMN_SHORT_LABELS, SLA_MINUTES, ageMinutes, type BoardColumn } from "./constants";
import { ResizeHandle, usePanelWidth } from "./PanelResize";
import { TrackingMap } from "./TrackingMap";

export const BOARD_KEY = "admin-orders";
// Couriers ping every 15 s while delivering, so a slower poll would leave the map pin visibly behind.
const MAP_POLL_MS = 5_000;

function useRefreshBoard() {
  const { branchId } = useBranch();
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: [BOARD_KEY, branchId] });
    void queryClient.invalidateQueries({ queryKey: ["admin-couriers", branchId] });
  };
}

const ORDER_PILL: Record<string, string> = {
  PENDING_PAYMENT: "pill-warning",
  PAID: "pill-info",
  ACCEPTED: "pill-info",
  PICKING: "pill-warning",
  ON_DELIVERY: "pill-primary",
  DELIVERED: "pill-success",
  FAILED: "pill-danger",
  CANCELLED: "pill-danger",
};

const STATUS_LABELS: Record<string, string> = {
  ...COLUMN_LABELS,
  PENDING_PAYMENT: "Menunggu bayar",
  DELIVERED: "Terkirim",
  FAILED: "Gagal kirim",
  CANCELLED: "Dibatalkan",
};

function AssignDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const { branchId } = useBranch();
  const toast = useToast();
  const refresh = useRefreshBoard();
  const [target, setTarget] = useState("");
  const couriers = useQuery({
    queryKey: ["admin-couriers", branchId],
    enabled: !!branchId,
    queryFn: async () =>
      (await api.get<AdminCouriersResponse>("/admin/couriers", { params: { branch_id: branchId } })).data,
  });
  const idle = couriers.data?.couriers.filter((c) => c.status === "IDLE") ?? [];

  const assign = useMutation({
    mutationFn: async () =>
      api.post(`/admin/orders/${order.id}/assign`, { courier_id: target, idempotency_key: crypto.randomUUID() }),
    onSuccess: () => {
      toast("success", `${order.code} ditugaskan`);
      refresh();
      onClose();
    },
    onError: (err) => toast("error", errorMessage(err)),
  });

  return (
    <Dialog title={`Tugaskan ${order.code}`}>
      <div className="field-label flex flex-col gap-1.5">
        <span>Kurir (IDLE)</span>
        <Select
          label="Kurir"
          className="w-full"
          value={target}
          onChange={setTarget}
          disabled={couriers.isLoading}
          options={[
            { value: "", label: "Pilih kurir…", disabled: true },
            ...idle.map((c) => ({ value: c.user_id, label: c.name, hint: c.partner_name })),
          ]}
        />
      </div>
      {couriers.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(couriers.error)}
        </p>
      )}
      {couriers.isSuccess && idle.length === 0 && <p className="notice">Tidak ada kurir IDLE.</p>}
      {assign.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(assign.error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button className="btn btn-secondary" onClick={onClose} disabled={assign.isPending}>
          Batal
        </button>
        <button className="btn btn-primary" onClick={() => assign.mutate()} disabled={assign.isPending || !target}>
          {assign.isPending ? "Memproses…" : "Tugaskan"}
        </button>
      </div>
    </Dialog>
  );
}

function ReleaseDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshBoard();
  const [reason, setReason] = useState("");

  const release = useMutation({
    mutationFn: async () =>
      api.post(`/admin/orders/${order.id}/release`, { reason: reason.trim(), idempotency_key: crypto.randomUUID() }),
    onSuccess: () => {
      toast("success", `${order.code} kembali ke Menunggu kurir`);
      refresh();
      onClose();
    },
    onError: (err) => toast("error", errorMessage(err)),
  });

  return (
    <Dialog title={`Lepas kurir dari ${order.code}?`}>
      <p className="text-sm text-muted-foreground">
        Order kembali ke "Menunggu kurir"{order.assigned_courier ? ` dan ${order.assigned_courier.name} menjadi IDLE` : ""}.
      </p>
      <label className="field-label flex flex-col gap-1.5">
        Alasan
        <textarea
          className="field"
          maxLength={200}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={release.isPending}
        />
      </label>
      {release.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(release.error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button className="btn btn-secondary" onClick={onClose} disabled={release.isPending}>
          Batal
        </button>
        <button
          className="btn btn-danger"
          onClick={() => release.mutate()}
          disabled={release.isPending || reason.trim() === ""}
        >
          {release.isPending ? "Memproses…" : "Lepas kurir"}
        </button>
      </div>
    </Dialog>
  );
}

const CANCEL_REASONS = ["Stok habis", "Permintaan pelanggan", "Alamat di luar jangkauan", "Pembayaran bermasalah"];

// Which statuses each role may cancel; mirrors the server's transition table.
const CANCELLABLE: Record<string, readonly AdminOrder["status"][]> = {
  branch_admin: ["PAID", "ACCEPTED"],
  super_admin: ["PAID", "ACCEPTED", "PICKING", "READY"],
};

function CancelDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const { branchId } = useBranch();
  const toast = useToast();
  const refresh = useRefreshBoard();
  const [reason, setReason] = useState("");
  // One key per dialog, so a retry after a lost response cannot cancel twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const valid = reason.trim().length >= 3;

  const cancel = useMutation({
    mutationFn: async () =>
      api.post(`/admin/orders/${order.id}/cancel`, { reason: reason.trim(), branch_id: branchId, idempotency_key: idempotencyKey }),
    onSuccess: () => {
      toast("success", `${order.code} dibatalkan. Stoknya kembali ke cabang.`);
      refresh();
      onClose();
    },
  });

  return (
    <Dialog title={`Batalkan ${order.code}?`}>
      <p className="text-sm text-muted-foreground">
        Pelanggan melihat order ini sebagai Dibatalkan beserta alasannya, dan barangnya kembali bisa dijual
        {order.assigned_courier ? `. ${order.assigned_courier.name} kembali siap menerima order` : ""}.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Alasan cepat">
        {CANCEL_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            className="chip"
            aria-pressed={reason === r}
            onClick={() => setReason(r)}
            disabled={cancel.isPending}
          >
            {r}
          </button>
        ))}
      </div>
      <label className="field-label flex flex-col gap-1.5">
        Alasan
        <textarea
          className="field"
          rows={2}
          maxLength={200}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={cancel.isPending}
          placeholder="Tulis alasan atau pilih di atas"
        />
      </label>
      <p className="notice">Refund penuh dibuat otomatis. Transfer dananya dari menu Refund setelah pelanggan mengisi rekening.</p>
      {cancel.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(cancel.error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button className="btn btn-secondary" onClick={onClose} disabled={cancel.isPending}>
          Kembali
        </button>
        <button className="btn btn-danger" onClick={() => cancel.mutate()} disabled={cancel.isPending || !valid}>
          {cancel.isPending ? "Membatalkan…" : "Batalkan order"}
        </button>
      </div>
    </Dialog>
  );
}

function slaState(order: AdminOrder) {
  const age = ageMinutes(order.last_transition_at ?? order.created_at, Date.now());
  const column = BOARD_COLUMNS.find((c) => c === order.status);
  return { age, late: column !== undefined && age > SLA_MINUTES[column] };
}

function OrderActions({ order }: { order: AdminOrder }) {
  const { user } = useAuth();
  const toast = useToast();
  const refresh = useRefreshBoard();
  const [dialog, setDialog] = useState<"assign" | "release" | "cancel" | null>(null);
  const isBranchAdmin = user?.role === "branch_admin";
  const canCancel = (CANCELLABLE[user?.role ?? ""] ?? []).includes(order.status);

  const accept = useMutation({
    mutationFn: async () =>
      api.post(`/admin/orders/${order.id}/transition`, { to: "ACCEPTED", idempotency_key: crypto.randomUUID() }),
    onSuccess: () => {
      toast("success", `${order.code} diterima`);
      refresh();
    },
    onError: (err) => toast("error", errorMessage(err)),
  });

  return (
    <>
      {isBranchAdmin && order.status === "PAID" && (
        <button className="btn btn-primary btn-lg btn-block" disabled={accept.isPending} onClick={() => accept.mutate()}>
          {accept.isPending ? "Memproses…" : "Terima"}
        </button>
      )}
      {isBranchAdmin && order.status === "ACCEPTED" && (
        <button className="btn btn-secondary btn-block" onClick={() => setDialog("assign")}>
          Tugaskan manual
        </button>
      )}
      {isBranchAdmin && order.status === "PICKING" && (
        <button className="btn btn-danger-quiet btn-block" onClick={() => setDialog("release")}>
          Lepas kurir
        </button>
      )}
      {canCancel && (
        <button className="btn btn-danger-quiet btn-block" onClick={() => setDialog("cancel")}>
          Batalkan order
        </button>
      )}
      {accept.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(accept.error)}
        </p>
      )}
      {dialog === "assign" && <AssignDialog order={order} onClose={() => setDialog(null)} />}
      {dialog === "release" && <ReleaseDialog order={order} onClose={() => setDialog(null)} />}
      {dialog === "cancel" && <CancelDialog order={order} onClose={() => setDialog(null)} />}
    </>
  );
}

function ForcePaidButton({ order }: { order: AdminOrder }) {
  const { branchId } = useBranch();
  const toast = useToast();
  const queryClient = useQueryClient();
  const demoMode =
    useQuery({
      queryKey: ["meta-config"],
      queryFn: async () => (await api.get<MetaConfigResponse>("/meta/config")).data,
      staleTime: Infinity,
    }).data?.demo_mode === true;
  const forcePaid = useMutation({
    mutationFn: async () => api.post(`/admin/orders/${order.id}/force-paid`, { idempotency_key: crypto.randomUUID() }),
    onSuccess: () => {
      toast("success", "Order ditandai PAID");
      void queryClient.invalidateQueries({ queryKey: [BOARD_KEY, branchId] });
    },
    onError: (err) => toast("error", errorMessage(err)),
  });

  if (!demoMode) return null;
  return (
    <button className="btn btn-danger btn-block" disabled={forcePaid.isPending} onClick={() => forcePaid.mutate()}>
      Tandai PAID (demo)
    </button>
  );
}

function RouteBlock({ order, selected, from }: { order: AdminOrder; selected: boolean; from: string }) {
  const stop = (label: string, value: string, hint?: string) => (
    <div className="min-w-0">
      <p className={cn("t-label", selected && "text-rail-muted")}>{label}</p>
      <p className="truncate font-bold">{value}</p>
      {hint && <p className={cn("t-label truncate", selected && "text-rail-muted")}>{hint}</p>}
    </div>
  );
  return (
    <div className={cn("mt-3 flex gap-3 border-t pt-3", selected ? "border-rail-foreground/20" : "border-border")}>
      <div className="flex flex-col items-center py-1.5" aria-hidden="true">
        <span className={cn("size-2.5 rounded-full", selected ? "bg-rail-foreground" : "border-2 border-foreground")} />
        <span className={cn("my-1 w-px flex-1 border-l border-dashed", selected ? "border-rail-foreground/50" : "border-input")} />
        <span className="size-2.5 rounded-full bg-promo" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {stop("Dikirim dari", from)}
        {stop("Tujuan", order.receiver_name, order.area_hint)}
      </div>
    </div>
  );
}

function TrackCard({ order, selected, from, onSelect }: { order: AdminOrder; selected: boolean; from: string; onSelect: () => void }) {
  const { age, late } = slaState(order);
  return (
    <li>
      <button
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          "w-full rounded-lg border p-3.5 text-left text-sm transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.985]",
          selected ? "border-rail bg-rail text-rail-foreground" : "border-border bg-surface hover:border-foreground/50",
          late && !selected && "border-destructive bg-destructive-surface",
          late && selected && "ring-2 ring-destructive ring-offset-2 ring-offset-surface",
        )}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="truncate font-extrabold tabular-nums tracking-tight">{order.code}</span>
          <span className={cn("pill pill-dot shrink-0", ORDER_PILL[order.status])}>{STATUS_LABELS[order.status] ?? order.status}</span>
        </span>
        <span className="mt-3 flex items-center gap-2">
          <span className={cn("avatar size-9 text-sm", selected && "bg-rail-foreground/15 text-rail-foreground")} aria-hidden="true">
            {order.assigned_courier?.name.charAt(0) ?? "?"}
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-semibold">{order.assigned_courier?.name ?? "Belum ada kurir"}</span>
            <span
              className={cn(
                "block text-xs tabular-nums",
                late ? (selected ? "font-bold text-rail-foreground" : "font-bold text-destructive") : selected ? "text-rail-muted" : "text-muted-foreground",
              )}
            >
              {age} mnt di status ini{late ? ", melewati SLA" : ""}
            </span>
          </span>
        </span>
        <RouteBlock order={order} selected={selected} from={from} />
      </button>
    </li>
  );
}

function OrderChat({ input, empty }: { input: ChatOpenRequest | null; empty: string }) {
  if (!input) {
    return (
      <div className="empty-state m-auto w-full">
        <p>{empty}</p>
      </div>
    );
  }
  return <OpenedChat key={input.order_id ?? input.courier_id} input={input} />;
}

type PanelTab = "detail" | "courier" | "customer";

const PANEL_TABS: { id: PanelTab; label: string }[] = [
  { id: "detail", label: "Detail" },
  { id: "courier", label: "Chat kurir" },
  { id: "customer", label: "Chat pelanggan" },
];

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-semibold">{children}</dd>
    </div>
  );
}

interface OrderPanelProps {
  order: AdminOrder;
  from: string;
  width: number;
  onWidth: (w: number) => void;
}

function OrderPanel({ order, from, width, onWidth }: OrderPanelProps) {
  const { user } = useAuth();
  const [tab, setTab] = useState<PanelTab>("detail");
  // Follows the pointer during a drag; the saved width (and the map padding) changes on release.
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  const swapX = useSwapX(PANEL_TABS.findIndex((t) => t.id === tab));
  const { age } = slaState(order);
  const courier = order.assigned_courier;

  return (
    <section
      className="material group/panel relative z-[600] flex min-h-[28rem] flex-col gap-3 rounded-2xl p-4 xl:absolute xl:bottom-3 xl:right-3 xl:top-3 xl:min-h-0 xl:w-[var(--panel-w)]"
      style={{ "--panel-w": `${liveWidth ?? width}px` } as CSSProperties}
      aria-label={`Order ${order.code}`}
    >
      <ResizeHandle
        width={liveWidth ?? width}
        onDrag={setLiveWidth}
        onCommit={(w) => {
          setLiveWidth(null);
          onWidth(w);
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-extrabold tabular-nums tracking-tight">{order.code}</h2>
        <span className={cn("pill pill-dot", ORDER_PILL[order.status])}>{STATUS_LABELS[order.status] ?? order.status}</span>
      </div>
      <Segmented
        label="Panel order"
        value={tab}
        onChange={setTab}
        items={PANEL_TABS.map((t) => ({ id: t.id, title: t.label, label: <span className="whitespace-nowrap max-sm:text-xs">{t.label}</span> }))}
      />

      <div key={tab} className="swap-in flex min-h-0 flex-1 flex-col" style={{ "--swap-x": swapX } as CSSProperties}>
        {tab === "detail" && (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
            <dl className="divide-y divide-border border-y border-border">
              <DetailRow label="Dikirim dari">{from}</DetailRow>
              <DetailRow label="Penerima">{order.receiver_name}</DetailRow>
              <DetailRow label="Area">{order.area_hint}</DetailRow>
              <DetailRow label="Kurir">{courier?.name ?? "Belum ada kurir"}</DetailRow>
              <DetailRow label="Di status ini">{age} mnt</DetailRow>
            </dl>
            <div>
              <h3 className="t-label mb-1">Barang</h3>
              <ul className="divide-y divide-border text-sm">
                {order.items.map((item) => (
                  <li key={item.name} className="flex justify-between gap-3 py-2">
                    <span>{item.name}</span>
                    <span className="font-extrabold tabular-nums">×{item.qty}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 flex items-baseline justify-between border-t border-foreground pt-3">
                <span className="t-title">Total</span>
                <span className="text-2xl font-extrabold tabular-nums tracking-tight">{formatIDR(order.grand_total)}</span>
              </p>
            </div>
            <div className="mt-auto space-y-2">
              <OrderActions order={order} />
              {user?.role === "super_admin" && order.status === "PENDING_PAYMENT" && <ForcePaidButton order={order} />}
            </div>
          </div>
        )}
        {tab === "courier" && (
          <OrderChat
            input={courier ? { channel: "courier_admin", courier_id: courier.user_id } : null}
            empty="Belum ada kurir di order ini."
          />
        )}
        {tab === "customer" && <OrderChat input={{ channel: "customer_admin", order_id: order.id }} empty="" />}
      </div>
    </section>
  );
}

type ListTab = BoardColumn | "PENDING_PAYMENT" | "DONE";

const TAB_ORDER: ListTab[] = ["PENDING_PAYMENT", ...BOARD_COLUMNS, "DONE"];

const EMPTY_TEXT: Record<ListTab, string> = {
  PENDING_PAYMENT: "Tidak ada order yang menunggu pembayaran.",
  PAID: "Order baru muncul di sini setelah pelanggan membayar.",
  ACCEPTED: "Tidak ada order yang menunggu kurir.",
  PICKING: "Tidak ada order yang sedang disiapkan.",
  ON_DELIVERY: "Tidak ada order yang sedang diantar.",
  DONE: "Order yang selesai hari ini muncul di sini.",
};

function matches(order: AdminOrder, query: string) {
  const q = query.trim().toLowerCase();
  return !q || order.code.toLowerCase().includes(q) || order.receiver_name.toLowerCase().includes(q);
}

export function LiveBoard({ search }: { search: string }) {
  const { user } = useAuth();
  const { branchId, branchName, branches } = useBranch();
  const [tab, setTab] = useState<ListTab>("PAID");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // null is the live board; a date shows every order created that day.
  const [date, setDate] = useState<string | null>(null);
  const [panelWidth, setPanelWidth] = usePanelWidth();
  const couriers = useBranchCouriers(MAP_POLL_MS);
  const swapX = useSwapX(TAB_ORDER.indexOf(tab));
  const pickTab = useRef(false);
  const { data, isLoading, isError, error, isFetching } = useQuery({
    queryKey: [BOARD_KEY, branchId, date],
    enabled: !!branchId,
    refetchInterval: BOARD_POLL_MS,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (await api.get<AdminOrdersResponse>("/admin/orders", { params: { branch_id: branchId, date: date ?? undefined } })).data,
  });

  // After a date change, land on the first status that has orders that day instead of an empty tab.
  useEffect(() => {
    if (!pickTab.current || isFetching || !data) return;
    pickTab.current = false;
    const has = (t: ListTab) =>
      data.orders.some((o) => (t === "DONE" ? TERMINAL_STATUSES.includes(o.status) : o.status === t));
    if (!has(tab)) {
      const first = TAB_ORDER.find((t) => has(t) && (t !== "PENDING_PAYMENT" || user?.role === "super_admin"));
      if (first) setTab(first);
    }
  }, [data, isFetching, tab, user?.role]);

  const changeDate = (next: string | null) => {
    pickTab.current = true;
    setSelectedId(null);
    setDate(next);
  };

  if (!branchId) return <p className="p-4 text-sm text-muted-foreground md:p-6">Pilih cabang…</p>;
  if (isLoading)
    return (
      <div className="grid gap-4 p-4 md:p-6 lg:grid-cols-[24rem_minmax(0,1fr)]" role="status" aria-busy="true" aria-label="Memuat">
        <div className="skeleton h-96" />
        <div className="skeleton h-96" />
      </div>
    );
  if (isError)
    return (
      <div className="p-4 md:p-6">
        <p className="alert-box" role="alert">
          {errorMessage(error)}
        </p>
      </div>
    );

  const orders = (data?.orders ?? []).filter((o) => matches(o, search));
  const inTab = (t: ListTab) =>
    orders.filter((o) => (t === "DONE" ? TERMINAL_STATUSES.includes(o.status) : o.status === t));
  const showPending = user?.role === "super_admin" && inTab("PENDING_PAYMENT").length > 0;
  const tabs: { id: ListTab; short: string; title: string }[] = [
    ...(showPending ? [{ id: "PENDING_PAYMENT" as const, short: "Bayar", title: "Menunggu bayar" }] : []),
    ...BOARD_COLUMNS.map((c) => ({ id: c, short: COLUMN_SHORT_LABELS[c], title: COLUMN_LABELS[c] })),
    { id: "DONE", short: "Selesai", title: "Selesai" },
  ];
  const items = inTab(tab);
  const selected = items.find((o) => o.id === selectedId) ?? items[0] ?? null;
  const from = branchName ?? "Cabang";
  const branch = branches.find((b) => b.id === branchId) ?? null;

  return (
    <div className="grid grid-cols-1 gap-4 p-4 md:p-6 lg:h-[calc(100dvh-4rem)] lg:grid-cols-[24rem_minmax(0,1fr)]">
      <section className="card flex min-h-0 flex-col gap-4 max-lg:max-h-[38rem]">
        <div className="flex flex-col gap-3">
          <h1 className="t-headline">Tracking order</h1>
          <DatePicker label="Tanggal order" value={date} onChange={changeDate} max={toIsoDate(new Date())} placeholder="Live, semua order aktif" className="w-full" />
          {date && (
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-sm text-muted-foreground" aria-live="polite">
                {isFetching ? (
                  "Memuat…"
                ) : (
                  <>
                    <span className="font-extrabold tabular-nums text-foreground">{data?.orders.length ?? 0} order</span> di tanggal ini
                  </>
                )}
              </p>
              <button type="button" className="btn btn-secondary btn-sm live-btn shrink-0" onClick={() => changeDate(null)}>
                <span aria-hidden="true" className="live-dot" />
                Kembali ke live
              </button>
            </div>
          )}
        </div>
        <Segmented
          label="Status order"
          value={tab}
          onChange={setTab}
          items={tabs.map((t) => ({
            id: t.id,
            title: `${t.title}: ${inTab(t.id).length}`,
            label: (
              <>
                <span className="text-base font-extrabold leading-tight tabular-nums">{inTab(t.id).length}</span>
                <span className="max-w-full truncate text-[0.6875rem] font-semibold leading-tight">{t.short}</span>
              </>
            ),
          }))}
        />
        <ul
          key={tab}
          // The late ring sits 4px outside a card; the matching inset keeps the scroll box from clipping it on every side.
          className="swap-in -m-1.5 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-1.5"
          style={{ "--swap-x": swapX } as CSSProperties}
        >
          {items.map((o) => (
            <TrackCard key={o.id} order={o} selected={o.id === selected?.id} from={from} onSelect={() => setSelectedId(o.id)} />
          ))}
          {items.length === 0 && (
            <li className="empty-state my-auto">
              <p>
                {search.trim()
                  ? "Tidak ada order yang cocok."
                  : date
                    ? "Tidak ada order dengan status ini di tanggal tersebut."
                    : EMPTY_TEXT[tab]}
              </p>
            </li>
          )}
        </ul>
      </section>

      <div className="flex min-h-0 flex-col gap-4 xl:relative">
        <div className="relative isolate h-72 shrink-0 overflow-hidden rounded-2xl border border-border sm:h-96 lg:h-auto lg:min-h-64 lg:flex-1 xl:absolute xl:inset-0">
          <TrackingMap order={selected} couriers={couriers.data?.couriers ?? []} branch={branch} panelWidth={panelWidth} />
        </div>
        {selected && <OrderPanel key={selected.id} order={selected} from={from} width={panelWidth} onWidth={setPanelWidth} />}
      </div>
    </div>
  );
}
