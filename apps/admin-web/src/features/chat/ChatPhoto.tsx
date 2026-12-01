import { useRef } from "react";
import type { ChatMessage } from "@2m/shared";
import { IconClose, IconImage } from "../../components/Icons";

// One chat message. A photo fills the bubble and opens full size in a new tab; any text sits under it.
export function MessageBubble({ m, onImageLoad }: { m: ChatMessage; onImageLoad?: () => void }) {
  const side = m.mine ? "bubble-mine" : "bubble-other";
  if (!m.image_url) return <p className={`bubble ${side}`}>{m.body}</p>;
  return (
    <div className={`bubble bubble-has-photo ${side}`}>
      <a href={m.image_url} target="_blank" rel="noreferrer" className="bubble-photo" aria-label="Buka foto ukuran penuh">
        <img src={m.image_url} alt={`Foto dari ${m.sender_name}`} loading="lazy" onLoad={onImageLoad} />
      </a>
      {m.body && <p>{m.body}</p>}
    </div>
  );
}

// Opens the photo picker (camera or gallery on a phone).
export function AttachPhotoButton({ onPick, disabled }: { onPick: (file: File) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onPick(file);
        }}
      />
      <button type="button" className="icon-btn" aria-label="Lampirkan foto" disabled={disabled} onClick={() => input.current?.click()}>
        <IconImage />
      </button>
    </>
  );
}

export function PhotoDraftThumb({ url, onRemove, disabled }: { url: string; onRemove: () => void; disabled?: boolean }) {
  return (
    <div className="photo-draft">
      <img src={url} alt="Foto yang akan dikirim" />
      <button type="button" className="icon-btn" aria-label="Hapus foto" onClick={onRemove} disabled={disabled}>
        <IconClose />
      </button>
    </div>
  );
}
