import { useRef, type ReactEventHandler } from "react";
import { IconClose } from "./icons";
import { Layer, useModal } from "./Layer";

// One photo over the dimmed page. A tap anywhere, Escape or the round button closes it.
export function PhotoZoom({ src, alt, onClose, onError }: { src: string; alt: string; onClose: () => void; onError?: ReactEventHandler<HTMLImageElement> }) {
  const panel = useRef<HTMLDivElement>(null);
  const onKeyDown = useModal(panel, onClose);
  return (
    <Layer className="dialog-backdrop" role="dialog" aria-modal="true" aria-label={alt} onKeyDown={onKeyDown} onClick={onClose}>
      <div ref={panel} tabIndex={-1} className="photo-zoom">
        <img src={src} alt={alt} onError={onError} />
        <button type="button" className="icon-btn" aria-label="Tutup foto">
          <IconClose />
        </button>
      </div>
    </Layer>
  );
}
