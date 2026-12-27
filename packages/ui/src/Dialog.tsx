import { useRef, type ReactNode } from "react";
import { cn } from "./cn";
import { Layer, useModal } from "./Layer";

interface Props {
  title: string;
  children: ReactNode;
  wide?: boolean;
  // Runs on Escape. Leave it out while a request is pending, so the answer is not missed. A click on the scrim does
  // nothing on purpose: it would throw away a half-filled form.
  onClose?: () => void;
}

export function Dialog({ title, children, wide = false, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const onKeyDown = useModal(panel, onClose);
  return (
    <Layer className="dialog-backdrop" role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown}>
      <div ref={panel} tabIndex={-1} className={cn("dialog-panel", wide && "dialog-panel-wide")}>
        <h2 className="t-title">{title}</h2>
        {children}
      </div>
    </Layer>
  );
}
