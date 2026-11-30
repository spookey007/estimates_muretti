"use client";

/** Small ? control - hover or focus to read plain-language help. */
export function HelpTip({ text }: { text: string }) {
  return (
    <span className="relative inline-flex align-middle">
      <button
        type="button"
        className="peer ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-[var(--border)] bg-white text-[10px] font-semibold leading-none text-[var(--muted)] hover:border-[var(--primary)] hover:text-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        aria-label="Help"
      >
        ?
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 w-56 -translate-x-1/2 rounded-lg border border-[var(--border)] bg-[var(--foreground)] px-2.5 py-2 text-left text-[11px] font-normal leading-snug text-white opacity-0 shadow-lg transition-opacity peer-hover:opacity-100 peer-focus:opacity-100 peer-focus-visible:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}
