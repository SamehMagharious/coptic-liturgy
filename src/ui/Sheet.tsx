import { ReactNode, useEffect, useRef } from "react";
import { useApp } from "./AppContext";

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  side?: "bottom" | "start" | "full";
}

/** Modal sheet: slides up from the bottom (or in from the side for the contents). */
export function Sheet({ open, title, onClose, children, side = "bottom" }: Props) {
  const { t } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className={`scrim scrim-${side}`} onClick={onClose}>
      <div
        className={`sheet ${side}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t.close}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
