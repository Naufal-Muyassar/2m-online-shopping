import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ASSISTANT_MESSAGE_MAX, type AssistantAskResponse, type AssistantHistoryItem } from "@2m/shared";
import { IconAlert, IconBack, IconSend, IconTelegram } from "../../components/Icons";
import { AdminChatButton, AssistantCardView } from "./AssistantCard";
import { AiAnswer, BotAvatar, Thinking } from "./AssistantMessage";
import { ErrorCard } from "../../components/States";
import { TELEGRAM_BOT_URL } from "../../lib/links";
import { cn } from "../../lib/utils";
import {
  assistantFailure,
  assistantFailureMessage,
  COMPLAINT_MESSAGE,
  isComplaint,
  NO_ANSWER_MESSAGE,
  needsAdminNotice,
  tooLongMessage,
  type AssistantFailure,
} from "./errors";
import { lastBranchId, useAssistantAsk, useAssistantHistory } from "./queries";

type Turn =
  | { id: string; question: string; state: "pending" }
  | { id: string; question: string; state: "answered"; res: AssistantAskResponse }
  | { id: string; question: string; state: "failed"; failure: AssistantFailure; message: string };

const SUGGESTIONS = ["Berapa ongkos kirimnya?", "Jam berapa toko buka?", "Bagaimana cara minta refund?"];

const fmtClock = (iso: string) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

function dayLabel(iso: string): string {
  const day = new Date(iso).toDateString();
  if (day === new Date().toDateString()) return "Hari ini";
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

function HistoryTurns({ items }: { items: AssistantHistoryItem[] }) {
  return (
    <>
      {items.map((m, i) => {
        const newDay = i === 0 || dayLabel(items[i - 1]!.created_at) !== dayLabel(m.created_at);
        return (
          <div key={m.id} className="flex flex-col gap-3">
            {newDay && <p className="chat-day">{dayLabel(m.created_at)}</p>}
            <p className="bubble bubble-mine">{m.message}</p>
            <AiAnswer text={m.answer} fallback={m.fallback_used} time={fmtClock(m.created_at)} />
          </div>
        );
      })}
    </>
  );
}

function Failure({ turn, latest, onRetry }: { turn: Extract<Turn, { state: "failed" }>; latest: boolean; onRetry: () => void }) {
  const canRetry = turn.failure === "down" || turn.failure === "other";
  const offerAdmin = turn.failure === "down" || turn.failure === "quota";
  return (
    <div role="alert" className="alert-box ai-msg-aside flex flex-col items-start gap-3">
      <p className="flex items-start gap-2">
        <IconAlert className="mt-0.5 shrink-0 text-base" />
        {turn.message}
      </p>
      {(canRetry || offerAdmin) && (
        <div className="flex flex-wrap gap-2">
          {offerAdmin && <AdminChatButton primary={latest} />}
          {canRetry && (
            <button type="button" onClick={onRetry} className="btn btn-secondary btn-sm">
              Coba lagi
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function SessionTurn({ turn, latest, onRetry }: { turn: Turn; latest: boolean; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="bubble bubble-mine">{turn.question}</p>
      {turn.state === "pending" && <Thinking />}
      {turn.state === "answered" && (
        <>
          <AiAnswer text={turn.res.answer} fallback={turn.res.fallback_used} sources={turn.res.sources} animate>
            {turn.res.card && <AssistantCardView card={turn.res.card} />}
          </AiAnswer>
          {needsAdminNotice(turn.res) && (
            <div className="notice ai-msg-aside flex flex-col items-start gap-3">
              <p>{isComplaint(turn.res) ? COMPLAINT_MESSAGE : NO_ANSWER_MESSAGE}</p>
              <AdminChatButton />
            </div>
          )}
        </>
      )}
      {turn.state === "failed" && <Failure turn={turn} latest={latest} onRetry={onRetry} />}
    </div>
  );
}

export function AssistantPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const history = useAssistantHistory();
  const ask = useAssistantAsk();
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [threadId, setThreadId] = useState<string | undefined>();
  const [remaining, setRemaining] = useState<number | undefined>();
  const endRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  // True while the reader is at the bottom; then a reply being written keeps the view on its last line.
  const stickRef = useRef(true);

  const pastItems = (history.data?.pages.flatMap((p) => p.items) ?? []).slice().reverse();
  const lastTurn = turns.at(-1);
  const busy = lastTurn?.state === "pending";
  const tooLong = tooLongMessage(text);
  const loadedOnce = history.isSuccess;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, loadedOnce]);

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const follow = new MutationObserver(() => {
      if (stickRef.current) main.scrollTop = main.scrollHeight;
    });
    follow.observe(main, { childList: true, subtree: true, characterData: true });
    return () => follow.disconnect();
  }, []);

  function onScroll() {
    const main = mainRef.current;
    if (main) stickRef.current = main.scrollHeight - main.scrollTop - main.clientHeight < 96;
  }

  function back() {
    // Opened from a page in the app: go back to it. Opened directly: the catalogue entry.
    if (location.key !== "default") navigate(-1);
    else navigate("/");
  }

  function send(question: string, replaceId?: string) {
    const message = question.trim();
    if (!message || busy || tooLongMessage(message)) return;
    const id = replaceId ?? crypto.randomUUID();
    setTurns((all) => [...all.filter((t) => t.id !== id), { id, question: message, state: "pending" }]);
    ask.mutate(
      { message, thread_id: threadId, branch_id: lastBranchId() },
      {
        onSuccess: (res) => {
          setThreadId(res.thread_id);
          setRemaining(res.remaining_today);
          setTurns((all) => all.map((t) => (t.id === id ? { id, question: message, state: "answered", res } : t)));
        },
        onError: (err) => {
          const failure = assistantFailure(err);
          if (failure === "quota") setRemaining(0);
          setTurns((all) =>
            all.map((t) =>
              t.id === id ? { id, question: message, state: "failed", failure, message: assistantFailureMessage(err) } : t,
            ),
          );
        },
      },
    );
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy || tooLong) return;
    send(text);
    setText("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  const empty = loadedOnce && pastItems.length === 0 && turns.length === 0;
  const count = text.trim().length;

  return (
    <div className="mx-auto flex h-dvh w-full max-w-3xl flex-col bg-background md:border-x md:border-border">
      <header className="app-header">
        <button type="button" onClick={back} aria-label="Kembali" className="icon-btn">
          <IconBack />
        </button>
        <BotAvatar thinking={busy} />
        <div className="min-w-0 flex-1 leading-tight">
          <h1 className="t-title flex items-center gap-2 truncate">
            Asisten 2M <span className="pill pill-primary">AI</span>
          </h1>
          <p className="t-label mt-0.5 truncate">
            {busy ? "Sedang berpikir…" : remaining === undefined ? "Jawaban dari FAQ toko" : `Jawaban dari FAQ toko · sisa ${remaining} pertanyaan hari ini`}
          </p>
        </div>
        <a href={TELEGRAM_BOT_URL} target="_blank" rel="noreferrer" aria-label="Buka di Telegram" title="Buka di Telegram" className="icon-btn">
          <IconTelegram />
        </a>
      </header>

      {/* `relative` keeps the absolute sr-only answers inside this scroller; without it they stretch the whole page. */}
      <main ref={mainRef} onScroll={onScroll} className="relative flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-3 md:px-6" aria-live="polite">
        {history.isLoading && (
          <div className="space-y-3 pt-2" aria-busy="true" aria-label="Memuat riwayat">
            <div className="skeleton ml-auto h-10 w-1/2" />
            <div className="skeleton h-16 w-2/3" />
          </div>
        )}
        {history.isError && <ErrorCard message="Riwayat tanya jawab gagal dimuat." onRetry={() => void history.refetch()} />}

        {history.hasNextPage && (
          <button
            type="button"
            onClick={() => void history.fetchNextPage()}
            disabled={history.isFetchingNextPage}
            className="btn btn-secondary btn-sm self-center"
          >
            {history.isFetchingNextPage ? "Memuat…" : "Muat pertanyaan sebelumnya"}
          </button>
        )}

        <HistoryTurns items={pastItems} />

        {empty && (
          <div className="empty-state my-auto animate-rise">
            <BotAvatar size="lg" />
            <p className="t-title text-foreground">Halo, aku Asisten 2M.</p>
            <p className="text-sm">Asisten AI untuk pertanyaan seputar belanja: ongkir, jam buka, cara bayar, atau refund. Jawaban diambil dari FAQ toko.</p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => send(s)} className="btn btn-secondary btn-sm">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.length > 0 && pastItems.length > 0 && <p className="chat-day">Sesi ini</p>}
        {turns.map((t) => (
          <SessionTurn key={t.id} turn={t} latest={t === lastTurn} onRetry={() => send(t.question, t.id)} />
        ))}
        <div ref={endRef} />
      </main>

      <form onSubmit={submit} className="flex flex-col gap-2 border-t border-border bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-6">
        {tooLong && (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {tooLong}
          </p>
        )}
        <div className="composer">
          <textarea
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Tulis pertanyaan…"
            aria-label="Tulis pertanyaan"
            aria-invalid={tooLong ? true : undefined}
            className="composer-field"
          />
          <button type="submit" aria-label="Kirim pertanyaan" disabled={!text.trim() || busy || !!tooLong} className="send-btn">
            <IconSend />
          </button>
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="t-label">Asisten AI bisa keliru. Untuk pesananmu, cek halaman Pesanan.</p>
          {count > ASSISTANT_MESSAGE_MAX * 0.8 && (
            <p className={cn("t-label shrink-0 tabular-nums", tooLong && "text-destructive")}>
              {count}/{ASSISTANT_MESSAGE_MAX}
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
