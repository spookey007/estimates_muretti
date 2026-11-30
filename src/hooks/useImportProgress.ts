"use client";

import { useCallback, useRef, useState } from "react";
import type { ImportProgressState } from "@/components/ui/ImportProgress";

type Stage = { at: number; label: string; detail: string };

const PDF_STAGES: Stage[] = [
  { at: 8, label: "Preparing", detail: "Checking file and catalog settings..." },
  { at: 18, label: "Uploading", detail: "Sending the drawing to the server..." },
  {
    at: 35,
    label: "Reading pages",
    detail: "Converting PDF pages for the model...",
  },
  {
    at: 55,
    label: "AI takeoff",
    detail: "Finding rooms and closet parts on the drawings...",
  },
  {
    at: 78,
    label: "Matching catalog",
    detail: "Mapping parts to product codes...",
  },
  { at: 92, label: "Pricing", detail: "Building the draft estimate..." },
];

const ANALYZE_STAGES: Stage[] = [
  { at: 10, label: "Uploading", detail: "Sending the drawing..." },
  {
    at: 35,
    label: "Scanning pages",
    detail: "Looking at elevations and labels...",
  },
  {
    at: 65,
    label: "Understanding job",
    detail: "Finding closets and what is unclear...",
  },
  {
    at: 88,
    label: "Preparing questions",
    detail: "Building questions for you...",
  },
];

const QUOTE_STAGES: Stage[] = [
  { at: 12, label: "Preparing", detail: "Checking file and catalog..." },
  { at: 30, label: "Uploading", detail: "Sending quote files..." },
  { at: 55, label: "Parsing", detail: "Reading totals and line items..." },
  { at: 82, label: "Pricing", detail: "Applying catalog multipliers..." },
];

/**
 * Staged progress while awaiting a non-streaming API call.
 * Caps below 96% until finish() so the bar never claims completion early.
 */
export function useImportProgress(
  kind: "pdf" | "quote" | "analyze" = "pdf",
) {
  const stages =
    kind === "analyze"
      ? ANALYZE_STAGES
      : kind === "quote"
        ? QUOTE_STAGES
        : PDF_STAGES;
  const [state, setState] = useState<ImportProgressState>({
    open: false,
    percent: 0,
    label: "",
  });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimers = useCallback(() => {
    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
    if (tick.current) {
      clearInterval(tick.current);
      tick.current = null;
    }
  }, []);

  const start = useCallback(() => {
    clearTimers();
    setState({
      open: true,
      percent: 3,
      label: stages[0].label,
      detail: stages[0].detail,
    });

    stages.forEach((stage, i) => {
      const t = setTimeout(
        () => {
          setState((prev) => ({
            ...prev,
            open: true,
            percent: stage.at,
            label: stage.label,
            detail: stage.detail,
          }));
        },
        400 + i * 1800,
      );
      timers.current.push(t);
    });

    tick.current = setInterval(() => {
      setState((prev) => {
        if (!prev.open || prev.percent >= 95) return prev;
        const next = Math.min(95, prev.percent + 0.4);
        return { ...prev, percent: next };
      });
    }, 800);
  }, [clearTimers, stages]);

  const finish = useCallback(
    (ok: boolean, message?: string) => {
      clearTimers();
      if (ok) {
        setState({
          open: true,
          percent: 100,
          label: "Done",
          detail: message || "Ready.",
        });
        const t = setTimeout(() => {
          setState({ open: false, percent: 0, label: "" });
        }, 500);
        timers.current.push(t);
      } else {
        setState({ open: false, percent: 0, label: "" });
      }
    },
    [clearTimers],
  );

  return { progress: state, start, finish };
}
