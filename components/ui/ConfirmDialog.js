"use client";

import { useEffect, useRef } from "react";

const TONES = {
  primary: "bg-[#1967D2] hover:bg-[#1454B0]",
  success: "bg-emerald-600 hover:bg-emerald-700",
  danger: "bg-rose-600 hover:bg-rose-700",
  navy: "bg-[#0B2240] hover:bg-[#16355D]",
};

/**
 * Confirmation modal used before any workflow action (approve, flag, forward, status
 * change, delete, publish). Optional `reason` textarea when `reasonLabel` is set.
 * Bottom sheet on phones, centered dialog from `sm` up.
 */
export default function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "Confirm",
  tone = "primary",
  busy = false,
  reasonLabel = "",
  reason = "",
  onReasonChange,
  reasonRequired = false,
  onConfirm,
  onCancel,
}) {
  const cancelRef = useRef(null);
  const latest = useRef({ busy, onCancel });
  latest.current = { busy, onCancel };

  // Focus Cancel once when the dialog opens (not on every re-render, so typing a reason
  // keeps focus in the textarea); Escape closes unless an action is running.
  useEffect(() => {
    if (!open) return undefined;
    cancelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape" && !latest.current.busy) latest.current.onCancel?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const blocked = busy || (reasonRequired && !String(reason || "").trim());

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" role="presentation">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-slate-900/50 cursor-default"
        onClick={() => !busy && onCancel?.()}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
      >
        <h3 id="confirm-dialog-title" className="font-head font-extrabold text-base text-[#0B2240]">
          {title}
        </h3>
        <div className="text-xs text-slate-600 leading-relaxed space-y-2">{children}</div>
        {reasonLabel && (
          <div>
            <label htmlFor="confirm-dialog-reason" className="block text-xs font-bold text-slate-700 mb-1">
              {reasonLabel}
              {reasonRequired && <span className="text-rose-600"> *</span>}
            </label>
            <textarea
              id="confirm-dialog-reason"
              rows={3}
              value={reason}
              onChange={(e) => onReasonChange?.(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-xs focus:outline-none focus:border-[#1967D2]"
            />
          </div>
        )}
        <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={blocked}
            onClick={onConfirm}
            className={`flex-1 py-2.5 rounded-xl text-white font-bold text-xs cursor-pointer disabled:cursor-not-allowed disabled:bg-slate-300 ${TONES[tone] || TONES.primary}`}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
