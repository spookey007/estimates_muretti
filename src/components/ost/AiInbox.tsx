"use client";

import type { AiJob } from "@/ost/ai-job";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";

const ease = [0.22, 1, 0.36, 1] as const;

export function AiInbox({
  jobs,
  onApply,
  onDismiss,
  onOpen,
}: {
  jobs: AiJob[];
  onApply: (job: AiJob) => void;
  onDismiss: (job: AiJob) => void;
  onOpen: (job: AiJob) => void;
}) {
  const [open, setOpen] = useState(true);
  if (!jobs.length) return null;
  const working = jobs.filter((job) => job.status === "running").length;
  const past = jobs.filter((job) => job.status === "applied" || job.status === "dismissed").length;
  return (
    <section className="shrink-0 overflow-hidden border-b border-[#e7d7a1] bg-[#fff8e6] text-xs text-[#3b2c00]">
      <div className="flex items-center gap-2 px-2 py-1.5">
        <motion.button
          type="button"
          aria-expanded={open}
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          className="rounded px-1.5 py-1 text-[11px] font-semibold hover:bg-[#fff1c9]"
          onClick={() => setOpen((shown) => !shown)}
        >
          {open ? "Hide AI" : "Show AI"}
        </motion.button>
        <p className="min-w-0 flex-1 truncate font-semibold">
          {working ? `AI · ${working} working` : past === jobs.length ? `AI · ${jobs.length} earlier` : `AI · ${jobs.length}`}
        </p>
      </div>
      <AnimatePresence initial={false}>
      {open ? (
        <motion.ul
          key="ai-jobs"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.28, ease }}
          className="max-h-36 space-y-1 overflow-y-auto px-2 pb-2 sm:max-h-28"
        >
          {jobs.map((job, index) => (
            <motion.li
              key={job.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: index * 0.04, ease }}
              className="grid gap-1 rounded-md bg-white/80 px-2 py-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                {job.status === "running" ? <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#c9a227] border-t-transparent" /> : <span className="shrink-0 rounded bg-[#c9a227] px-1 py-0.5 text-[10px] font-bold">AI</span>}
                <button type="button" className="min-w-0 truncate text-left font-semibold hover:underline" onClick={() => onOpen(job)}>
                  {job.bidName || "Bid"} · {job.pageLabel || "Sheet"}
                </button>
              </div>
              <span className="min-w-0 truncate text-[#6b5a2e] sm:flex-1">{job.conditions.map((item) => item.name).join(", ")}</span>
              <div className="flex flex-wrap items-center gap-2">
                {job.status === "running" ? <span>Working. You can switch bids.</span> : null}
                {job.status === "ready" ? (
                  <button type="button" className="rounded bg-[#c9a227] px-2 py-1 text-[11px] font-semibold" onClick={() => onApply(job)}>Apply</button>
                ) : null}
                {job.status === "applied" ? <span>Applied</span> : null}
                {job.status === "dismissed" ? <span>Dismissed</span> : null}
                {job.status === "failed" ? <span className="min-w-0 text-[#9a3412]">{job.error || "This read failed."}</span> : null}
                {job.status === "ready" || job.status === "failed" ? (
                  <button type="button" className="text-[11px] font-semibold text-[#6b5a2e] hover:underline" onClick={() => onDismiss(job)}>Dismiss</button>
                ) : null}
              </div>
            </motion.li>
          ))}
        </motion.ul>
      ) : null}
      </AnimatePresence>
    </section>
  );
}
