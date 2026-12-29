import { useEffect, type ReactNode } from "react";

export function ReviewDialog({
  title,
  open,
  onClose,
  children,
  confirmLabel,
  onConfirm,
  confirming,
  confirmDisabled,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  confirming?: boolean;
  confirmDisabled?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dialog-head">
          <h2 id="review-title">{title}</h2>
          <button type="button" className="ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={onClose}>
            Keep previewing
          </button>
          <button
            type="button"
            className="primary"
            onClick={onConfirm}
            disabled={confirming || confirmDisabled}
          >
            {confirming ? "Waiting for wallet…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
