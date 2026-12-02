"use client";

import { useState, type ReactNode } from "react";
import { STATUS_STYLE } from "@/lib/labels";
import { errorMessage, useI18n } from "@/i18n/I18nProvider";

type StatusKey = "available" | "on_loan" | "requested" | "approved" | "declined" | "cancelled" | "returned" | "overdue";

export function StatusBadge({ status }: { status: StatusKey }) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${STATUS_STYLE[status] ?? STATUS_STYLE.cancelled}`}>
      {t.status[status]}
    </span>
  );
}

export function TrustedBadge() {
  const { t } = useI18n();
  return (
    <span title={t.browse.trustedTitle} className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
      ★ {t.browse.trusted}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="card p-8 text-center text-sm text-zinc-500">{children}</div>;
}

export function Loading() {
  return (
    <div className="space-y-3" aria-busy="true">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="card h-20 animate-pulse" />
      ))}
    </div>
  );
}

/** Runs an async action, disables the button meanwhile and shows the server's error in the user's language. */
export function useAction() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(errorMessage(e, t));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-2 text-sm text-rose-700">
      {error}
    </p>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="card w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button onClick={onClose} className="rounded-md px-2 text-xl text-zinc-400 hover:text-zinc-700" aria-label={t.common.close}>
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
