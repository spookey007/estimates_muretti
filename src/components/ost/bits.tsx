"use client";

import { Icon } from "@/components/ost/icons";
import { AnimatePresence, motion } from "framer-motion";
import { useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";

const rise = { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const };

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0f2744]/50 p-2 sm:items-center sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onMouseDown={onClose}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[min(92dvh,860px)] w-full flex-col overflow-hidden rounded-t-2xl border border-[#d5dde6] bg-white shadow-2xl sm:rounded-2xl ${wide ? "max-w-4xl" : "max-w-2xl"}`}
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 10 }}
        transition={rise}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e6ebf0] px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#17324d]">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-xs leading-5 break-words text-[#5c6f82]">{subtitle}</p> : null}
          </div>
          <button type="button" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#334155] hover:bg-[#eef2f6]" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#e6ebf0] bg-[#f8fafc] px-3 py-3 sm:px-4">{footer}</div> : null}
      </motion.div>
    </motion.div>
  );
}

export function FieldSection({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[#e1e7ee] bg-[#f8fafc] p-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6f82]">{title}</h3>
      {hint ? <p className="mt-0.5 text-xs text-[#5c6f82]">{hint}</p> : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="mb-3 flex gap-1 overflow-x-auto rounded-lg bg-[#eef2f6] p-1">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={`relative shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold ${value === tab.id ? "text-white" : "text-[#334155]"}`}
        >
          {value === tab.id ? (
            <motion.span layoutId={`tab-${tabs.map((item) => item.id).join("-")}`} className="absolute inset-0 rounded-md bg-[#1e4d7b]" transition={rise} />
          ) : null}
          <span className="relative">{tab.label}</span>
        </button>
      ))}
    </div>
  );
}

export function CompactInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`h-9 w-full min-w-0 rounded-md border border-[#c5d0db] bg-white px-2 text-sm text-[#17324d] outline-none focus:border-[#3d6a8c] ${props.className ?? ""}`}
    />
  );
}

export function CompactSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`h-9 w-full min-w-0 rounded-md border border-[#c5d0db] bg-white px-2 text-sm text-[#17324d] outline-none focus:border-[#3d6a8c] ${props.className ?? ""}`}
    />
  );
}

export function usePage<T>(items: T[], size = 8) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages);
  const start = (current - 1) * size;
  return {
    page: current,
    pages,
    slice: items.slice(start, start + size),
    setPage,
    from: items.length ? start + 1 : 0,
    to: Math.min(items.length, start + size),
    total: items.length,
    size,
  };
}

export function Pager({
  page,
  pages,
  from,
  to,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c6f82]">
      <span>{from}–{to} of {total}</span>
      <div className="flex gap-1">
        <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#c5d0db] text-[#334155] disabled:opacity-40" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><Icon name="chevronLeft" /></button>
        <span className="px-2 py-1.5">{page} / {pages}</span>
        <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#c5d0db] text-[#334155] disabled:opacity-40" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><Icon name="chevronRight" /></button>
      </div>
    </div>
  );
}

export function ScreenFallback({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex min-h-40 flex-1 flex-col items-center justify-center gap-3 py-16" role="status" aria-live="polite">
      <motion.span
        className="h-9 w-9 rounded-full border-2 border-[#d5dde6] border-t-[#1e4d7b]"
        animate={{ rotate: 360 }}
        transition={{ duration: 0.75, repeat: Infinity, ease: "linear" }}
      />
      <span className="text-xs font-semibold text-[#5c6f82]">{label}</span>
    </div>
  );
}

export function MenuPanel({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.12 }}
          className="absolute left-0 z-30 mt-1 min-w-48 rounded-lg border border-[#d5dde6] bg-white py-1 text-[#17324d] shadow-lg"
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
