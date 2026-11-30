"use client";

export type ImportProgressState = {
  open: boolean;
  percent: number;
  label: string;
  detail?: string;
};

/** Full-screen progress while a long import (PDF AI / vendor quote) runs. */
export function ImportProgress({
  open,
  percent,
  label,
  detail,
}: ImportProgressState) {
  if (!open) return null;
  const pct = Math.max(0, Math.min(100, Math.round(percent)));

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-white p-5 shadow-xl">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-semibold text-[var(--foreground)]">
            {label}
          </p>
          <p className="text-lg font-semibold tabular-nums text-[var(--primary)]">
            {pct}%
          </p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e8eef4]">
          <div
            className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-300 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
        {detail ? (
          <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
            {detail}
          </p>
        ) : null}
        <p className="mt-2 text-[11px] text-[var(--muted)]">
          Keep this tab open. Large PDFs can take a few minutes.
        </p>
      </div>
    </div>
  );
}
