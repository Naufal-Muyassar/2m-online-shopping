import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AssistantAskResponse } from "@2m/shared";
import { IconBot, IconCheck, IconCopy } from "../../components/Icons";
import { cn } from "../../lib/utils";
import { parseRich, type Block, type Inline } from "./rich";

/** The assistant's face: an ink tile with the robot. `thinking` moves its eyes and blinks its antenna. */
export function BotAvatar({ thinking = false, size = "md" }: { thinking?: boolean; size?: "md" | "lg" }) {
  return (
    <span className={cn("bot-avatar", size === "lg" && "bot-avatar-lg", thinking && "is-thinking")} aria-hidden="true">
      <IconBot />
    </span>
  );
}

const THINKING_STEPS = ["Membaca FAQ toko…", "Mencari jawaban yang pas…", "Menyusun jawaban…"];
// After a long quiet spell the assistant server is asleep and the first answer can take up to a minute.
const SLOW_AFTER_MS = 8000;
const SLOW_LABEL = "Asisten sedang bersiap, mohon tunggu sebentar…";

/** Shown while the answer is on its way: the robot thinking and a line that says what it is doing. */
export function Thinking() {
  const [step, setStep] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setStep((s) => Math.min(s + 1, THINKING_STEPS.length - 1)), 1600);
    const late = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(late);
    };
  }, []);
  return (
    <div className="ai-msg" role="status" aria-label="Asisten sedang berpikir">
      <BotAvatar thinking />
      <div className="ai-msg-body">
        <p className="thinking-label" key={slow ? "slow" : step} aria-hidden="true">
          {slow ? SLOW_LABEL : THINKING_STEPS[step]}
        </p>
      </div>
    </div>
  );
}

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Reveals `length` characters over time, like a reply being written. About 90 characters a second,
 * never longer than 1.6s in total, and instant when reduced motion is on.
 */
function useReveal(length: number, animate: boolean) {
  const [shown, setShown] = useState(animate && !reducedMotion() ? 0 : length);
  useEffect(() => {
    if (shown >= length) return;
    const rate = Math.max(90, length / 1.6);
    const start = performance.now() - (shown / rate) * 1000;
    let frame = 0;
    const tick = (now: number) => {
      const next = Math.min(length, Math.floor(((now - start) / 1000) * rate));
      setShown(next);
      if (next < length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // Runs once per answer; `shown` only seeds the start time.
  }, [length]);
  return shown;
}

/** Renders parsed blocks, cut after `limit` characters so a reveal never shows raw `**`. */
function renderBlocks(blocks: Block[], limit: number): ReactNode[] {
  let budget = limit;
  const inline = (parts: Inline[]) =>
    parts.map((p, i) => {
      if (budget <= 0) return null;
      const text = p.text.slice(0, budget);
      budget -= p.text.length;
      return p.bold ? <strong key={i}>{text}</strong> : <Fragment key={i}>{text}</Fragment>;
    });

  const out: ReactNode[] = [];
  blocks.forEach((b, i) => {
    if (budget <= 0) return;
    if (b.kind === "p") out.push(<p key={i}>{inline(b.parts)}</p>);
    else {
      const items = b.items.flatMap((item, j) => (budget > 0 ? [<li key={j}>{inline(item)}</li>] : []));
      out.push(b.kind === "ul" ? <ul key={i}>{items}</ul> : <ol key={i} start={b.start}>{items}</ol>);
    }
  });
  return out;
}

const blockLength = (blocks: Block[]) =>
  blocks.reduce((n, b) => {
    const lines = b.kind === "p" ? [b.parts] : b.items;
    return n + lines.reduce((m, parts) => m + parts.reduce((k, p) => k + p.text.length, 0), 0);
  }, 0);

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(id);
  }, [copied]);
  return (
    <button
      type="button"
      className="icon-btn icon-btn-sm"
      aria-label={copied ? "Jawaban tersalin" : "Salin jawaban"}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true))}
    >
      {copied ? <IconCheck /> : <IconCopy />}
    </button>
  );
}

/**
 * One answer from the assistant: avatar on the left, the text open on the page (no bubble), then
 * sources and a copy button once the text has fully appeared.
 */
export function AiAnswer({
  text,
  fallback,
  sources,
  time,
  animate = false,
  children,
}: {
  text: string;
  fallback: boolean;
  sources?: AssistantAskResponse["sources"];
  /** Already formatted, for answers from the history. */
  time?: string;
  animate?: boolean;
  /** A card for the answer, shown once the text has fully appeared. */
  children?: ReactNode;
}) {
  const blocks = useMemo(() => parseRich(text), [text]);
  const total = useMemo(() => blockLength(blocks), [blocks]);
  const shown = useReveal(total, animate);
  const done = shown >= total;

  return (
    <div className="ai-msg">
      <BotAvatar />
      <div className="ai-msg-body">
        {fallback && <span className="pill pill-info self-start">Ringkasan langsung dari FAQ</span>}
        {/* Screen readers get the whole answer once; the reveal itself is visual only. */}
        <span className="sr-only">{text}</span>
        <div className={cn("ai-prose", !done && "is-writing")} aria-hidden="true">
          {renderBlocks(blocks, shown)}
        </div>
        {done && children && <div className="animate-fade-in">{children}</div>}
        {done && (
          <div className="ai-msg-foot animate-fade-in">
            {sources && sources.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Sumber jawaban">
                {sources.map((s) => (
                  <li key={s.id} className="source-chip">
                    {s.title}
                  </li>
                ))}
              </ul>
            )}
            <span className="ai-msg-meta">
              {time && <span className="t-label tabular-nums">{time}</span>}
              <CopyButton text={text} />
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
