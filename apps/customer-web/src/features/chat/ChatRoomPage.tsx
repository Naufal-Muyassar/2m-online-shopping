import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { CHAT_MESSAGE_MAX, type ChatMessage } from "@2m/shared";
import { errorMessage } from "../../lib/api";
import { useChatMarkRead, useChatMessages, useChatSend } from "../../lib/queries";
import { useToast } from "../../lib/toast";
import { IconBack, IconSend } from "../../components/Icons";
import { ErrorCard } from "../../components/States";
import { AttachPhotoButton, MessageBubble, PhotoDraftThumb } from "./ChatPhoto";
import { usePhotoDraft } from "./usePhotoDraft";

const fmtClock = (iso: string) =>
  new Date(iso).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

function dayLabel(iso: string): string {
  const day = new Date(iso).toDateString();
  if (day === new Date().toDateString()) return "Hari ini";
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function Messages({ messages, onImageLoad }: { messages: ChatMessage[]; onImageLoad: () => void }) {
  return (
    <>
      {messages.map((m, i) => {
        const newDay = i === 0 || dayLabel(messages[i - 1]!.created_at) !== dayLabel(m.created_at);
        return (
          <div key={m.id} className="flex flex-col gap-1">
            {newDay && <p className="chat-day">{dayLabel(m.created_at)}</p>}
            <MessageBubble m={m} onImageLoad={onImageLoad} />
            <p className={`t-label tabular-nums ${m.mine ? "self-end" : "self-start"}`}>{fmtClock(m.created_at)}</p>
          </div>
        );
      })}
    </>
  );
}

export function ChatRoomPage() {
  const { threadId = "" } = useParams();
  const toast = useToast();
  const { data, isLoading, isError, refetch } = useChatMessages(threadId);
  const send = useChatSend(threadId);
  const markRead = useChatMarkRead(threadId);
  const [text, setText] = useState("");
  const photo = usePhotoDraft(threadId);
  const [sending, setSending] = useState(false);
  const clientId = useRef(crypto.randomUUID());
  const endRef = useRef<HTMLDivElement>(null);
  const count = data?.messages.length ?? 0;
  const unread = data?.thread.unread_count ?? 0;

  const toEnd = () => {
    endRef.current?.scrollIntoView({ block: "end" });
  };
  useEffect(toEnd, [count]);
  useEffect(() => {
    if (unread > 0) markRead.mutate();
  }, [unread, threadId]);

  const thread = data?.thread;
  const back = thread?.order_id ? `/orders/${thread.order_id}` : "/chat";

  const busy = sending || photo.preparing;
  const canSubmit = (text.trim() !== "" || photo.draft !== null) && !busy;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!canSubmit) return;
    setSending(true);
    try {
      const image_key = await photo.upload();
      await send.mutateAsync({
        body: text.trim(),
        image_key,
        client_id: clientId.current,
      });
      clientId.current = crypto.randomUUID();
      setText("");
      photo.clear();
    } catch (err) {
      toast("error", errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  function pickPhoto(file: File) {
    photo.pick(file).catch((err: unknown) => toast("error", errorMessage(err)));
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  }

  return (
    <div className="mx-auto flex h-dvh w-full max-w-3xl flex-col bg-background">
      <header className="app-header">
        <Link to={back} aria-label="Kembali" className="icon-btn">
          <IconBack />
        </Link>
        <div className="min-w-0 flex-1 leading-tight">
          <h1 className="t-title truncate">{thread?.title ?? "Chat"}</h1>
          {thread?.order_code && <p className="t-label mt-0.5 truncate">Pesanan {thread.order_code}</p>}
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-3 md:px-6" aria-live="polite">
        {isLoading && (
          <div className="space-y-3 pt-2" aria-busy="true" aria-label="Memuat">
            <div className="skeleton h-12 w-2/3" />
            <div className="skeleton ml-auto h-12 w-1/2" />
          </div>
        )}
        {isError && <ErrorCard message="Gagal memuat chat." onRetry={() => void refetch()} />}
        {data && count === 0 && <p className="m-auto text-sm text-muted-foreground">Tulis pesan pertama Anda.</p>}
        {data && <Messages messages={data.messages} onImageLoad={toEnd} />}
        <div ref={endRef} />
      </main>

      {thread && !thread.can_send ? (
        <p className="notice mx-4 mb-4 text-center md:mx-6">Chat ditutup karena pesanan sudah selesai.</p>
      ) : (
        <form
          onSubmit={(e) => void submit(e)}
          className="mx-3 mb-[calc(0.75rem+env(safe-area-inset-bottom))] flex flex-col gap-3 rounded-2xl bg-surface p-2 shadow-md"
        >
          {photo.draft && <PhotoDraftThumb url={photo.draft.url} onRemove={photo.clear} disabled={sending} />}
          <div className="flex items-end gap-2">
            <AttachPhotoButton onPick={pickPhoto} disabled={busy} />
            <textarea
              rows={1}
              value={text}
              maxLength={CHAT_MESSAGE_MAX}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Tulis pesan…"
              aria-label="Tulis pesan"
              className="field max-h-32 resize-none rounded-[1.375rem] border-transparent bg-background"
            />
            <button type="submit" aria-label="Kirim" disabled={!canSubmit} className="send-btn">
              <IconSend />
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
