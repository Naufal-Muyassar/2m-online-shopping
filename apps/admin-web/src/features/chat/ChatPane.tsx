import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CHAT_MESSAGE_MAX, type ChatMessage } from "@2m/shared";
import { IconSend } from "../../components/Icons";
import { errorMessage } from "../../lib/api";
import { useToast } from "../../lib/toast";
import { AttachPhotoButton, MessageBubble, PhotoDraftThumb } from "./ChatPhoto";
import { useChatMarkRead, useChatMessages, useChatSend } from "./hooks";
import { usePhotoDraft } from "./usePhotoDraft";

const fmtClock = (iso: string) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

function dayLabel(iso: string): string {
  if (new Date(iso).toDateString() === new Date().toDateString()) return "Hari ini";
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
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
            <p className={`t-label tabular-nums ${m.mine ? "self-end" : "self-start"}`}>
              {m.mine ? `${m.sender_name} · ` : ""}
              {fmtClock(m.created_at)}
            </p>
          </div>
        );
      })}
    </>
  );
}

export function ChatPane({ threadId, showTitle = false }: { threadId: string; showTitle?: boolean }) {
  const toast = useToast();
  const { data, isLoading, isError, error } = useChatMessages(threadId);
  const send = useChatSend(threadId);
  const markRead = useChatMarkRead(threadId);
  const [text, setText] = useState("");
  const photo = usePhotoDraft(threadId);
  const [sending, setSending] = useState(false);
  const clientId = useRef(crypto.randomUUID());
  const listRef = useRef<HTMLDivElement>(null);
  const count = data?.messages.length ?? 0;
  const unread = data?.thread.unread_count ?? 0;

  const toEnd = () => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  };
  useEffect(toEnd, [count, threadId]);

  useEffect(() => {
    if (unread > 0) markRead.mutate();
  }, [unread, threadId]);

  const busy = sending || photo.preparing;
  const canSubmit = (text.trim() !== "" || photo.draft !== null) && !busy;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;
    setSending(true);
    try {
      const image_key = await photo.upload();
      await send.mutateAsync({ body: text.trim(), image_key, client_id: clientId.current });
      clientId.current = crypto.randomUUID();
      setText("");
      photo.clear();
    } catch (err) {
      toast("error", errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const pickPhoto = (file: File) => {
    photo.pick(file).catch((err: unknown) => toast("error", errorMessage(err)));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {showTitle && <h2 className="t-title">{data?.thread.title ?? "Chat"}</h2>}
      <div
        ref={listRef}
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-background p-3"
        aria-live="polite"
      >
        {isLoading && <div className="skeleton h-12 w-2/3" role="status" aria-busy="true" aria-label="Memuat" />}
        {isError && (
          <p className="alert-box" role="alert">
            {errorMessage(error)}
          </p>
        )}
        {data && count === 0 && <p className="m-auto text-sm text-muted-foreground">Belum ada pesan.</p>}
        {data && <Messages messages={data.messages} onImageLoad={toEnd} />}
      </div>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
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
            className="field max-h-32 resize-none"
          />
          <button type="submit" aria-label="Kirim" disabled={!canSubmit} className="send-btn">
            <IconSend />
          </button>
        </div>
      </form>
    </div>
  );
}
