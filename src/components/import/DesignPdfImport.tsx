"use client";

import { apiFetch } from "@/lib/client/api-fetch";
import type { ImportPriceListId } from "@/lib/import/design-pdf-prompt";
import type { DesignTakeoffDocument } from "@/lib/import/design-takeoff-document";
import type {
  DrawingAnalysis,
  DrawingQuestion,
  UserAnswers,
} from "@/lib/import/drawing-analysis";
import type { TakeoffAccuracyReport } from "@/lib/import/hybrid-takeoff-accuracy";
import type { EstimateRequest, EstimateResponse } from "@/lib/types";
import { HelpTip } from "@/components/ui/HelpTip";
import { ImportProgress } from "@/components/ui/ImportProgress";
import { useImportProgress } from "@/hooks/useImportProgress";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

type ImportApiResponse = {
  request: EstimateRequest;
  takeoff?: DesignTakeoffDocument;
  accuracy?: TakeoffAccuracyReport;
  estimate: EstimateResponse;
  warnings: string[];
  closets: { room: string; lineCount: number }[];
  model: string;
  provider_label?: string;
};

type WizardStep = "upload" | "questions" | "done";

function friendlyImportError(raw: string): string {
  if (/no valid estimate lines/i.test(raw)) {
    return "No closet parts found to price. Check your answers or use elevation sheets with sizes.";
  }
  return raw;
}

function defaultAnswers(analysis: DrawingAnalysis): UserAnswers {
  const next: UserAnswers = {};
  for (const q of analysis.questions) {
    if (q.id === "rooms_to_price" && q.options?.length) {
      next[q.id] = [...q.options];
    } else if (q.type === "boolean") {
      next[q.id] = false;
    } else if (q.type === "single" && q.options?.[0]) {
      next[q.id] = q.options[0];
    } else if (q.type === "multi" && q.options?.length) {
      next[q.id] = [...q.options];
    } else {
      next[q.id] = "";
    }
  }
  return next;
}

function QuestionField({
  q,
  value,
  onChange,
}: {
  q: DrawingQuestion;
  value: string | string[] | boolean | undefined;
  onChange: (v: string | string[] | boolean) => void;
}) {
  if (q.type === "boolean") {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{q.prompt}</span>
      </label>
    );
  }

  if (q.type === "multi" && q.options?.length) {
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">{q.prompt}</p>
        {q.help ? (
          <p className="text-xs text-[var(--muted)]">{q.help}</p>
        ) : null}
        <div className="flex flex-col gap-1.5">
          {q.options.map((opt) => {
            const on = selected.includes(opt);
            return (
              <label key={opt} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    if (on) onChange(selected.filter((x) => x !== opt));
                    else onChange([...selected, opt]);
                  }}
                />
                {opt}
              </label>
            );
          })}
        </div>
      </div>
    );
  }

  if (q.type === "single" && q.options?.length) {
    return (
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">{q.prompt}</span>
        <select
          className="field-control"
          value={typeof value === "string" ? value : q.options[0]}
          onChange={(e) => onChange(e.target.value)}
        >
          {q.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{q.prompt}</span>
      {q.help ? (
        <p className="text-xs text-[var(--muted)]">{q.help}</p>
      ) : null}
      <textarea
        className="field-control min-h-[3.5rem] resize-y"
        rows={2}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Your answer"
      />
    </label>
  );
}

export function DesignPdfImport({
  onImported,
  onError,
}: {
  onImported: (request: EstimateRequest, meta: ImportApiResponse) => void;
  onError: (message: string | null) => void;
}) {
  const [step, setStep] = useState<WizardStep>("upload");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [priceListId, setPriceListId] =
    useState<ImportPriceListId>("mobilstella-kreo-2026");
  const [projectName, setProjectName] = useState("");
  const [finish, setFinish] = useState<"melamine" | "lacquered">("melamine");
  const [measurementUnit, setMeasurementUnit] = useState<"mm" | "cm" | "in">(
    "mm",
  );
  const [measurementBasis, setMeasurementBasis] = useState<
    "finished" | "panel" | "opening"
  >("panel");
  const [system, setSystem] = useState<"with_panels" | "without_panels">(
    "with_panels",
  );
  const [analysis, setAnalysis] = useState<DrawingAnalysis | null>(null);
  const [answers, setAnswers] = useState<UserAnswers>({});
  const [analyzeModel, setAnalyzeModel] = useState<string | null>(null);
  const [takeoffModel, setTakeoffModel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lastMeta, setLastMeta] = useState<ImportApiResponse | null>(null);
  const [aiReady, setAiReady] = useState(false);

  const analyzeProgress = useImportProgress("analyze");
  const takeoffProgress = useImportProgress("pdf");
  const progress = analyzeProgress.progress.open
    ? analyzeProgress.progress
    : takeoffProgress.progress;

  useEffect(() => {
    apiFetch("/api/import-design-pdf")
      .then((r) => r.json())
      .then(
        (data: {
          api_key_set?: boolean;
          analyze_model?: string;
          takeoff_model?: string;
          provider_label?: string;
        }) => {
          setAiReady(data.api_key_set !== false);
          if (data.analyze_model) setAnalyzeModel(data.analyze_model);
          if (data.takeoff_model) setTakeoffModel(data.takeoff_model);
          if (data.api_key_set === false) {
            const msg = "AI is not configured (missing API key in web/.env).";
            onError(msg);
            toast.error(msg);
          }
        },
      )
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);

  const isMobilstella = priceListId === "mobilstella-kreo-2026";

  const onCatalogChange = (id: ImportPriceListId) => {
    setPriceListId(id);
    setMeasurementBasis(id === "mobilstella-kreo-2026" ? "panel" : "finished");
    setStep("upload");
    setAnalysis(null);
    setAnswers({});
    setLastMeta(null);
  };

  const runAnalyze = useCallback(async () => {
    if (!pdfFile) {
      const msg = "Choose a PDF first.";
      onError(msg);
      toast.error(msg);
      return;
    }
    setLoading(true);
    onError(null);
    setLastMeta(null);
    analyzeProgress.start();
    toast.message("Analyzing drawing...");
    try {
      const form = new FormData();
      form.append("file", pdfFile);
      form.append("phase", "analyze");
      form.append("price_list_id", priceListId);
      if (projectName.trim()) form.append("project_name", projectName.trim());
      form.append("measurement_unit", measurementUnit);
      form.append("measurement_basis", measurementBasis);
      form.append("system", system);
      form.append("finish", finish);
      form.append("billing_mode", "ai_bom");

      const res = await apiFetch("/api/import-design-pdf", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? `Analyze failed (${res.status})`);
      }
      const a = data.analysis as DrawingAnalysis;
      setAnalysis(a);
      setAnswers(defaultAnswers(a));
      setStep("questions");
      analyzeProgress.finish(true, "Analysis ready - answer the questions.");
      toast.success("Drawing analyzed. Answer the questions below.");
      if (data.model) setAnalyzeModel(data.model);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Analyze failed";
      analyzeProgress.finish(false);
      onError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [
    pdfFile,
    priceListId,
    projectName,
    measurementUnit,
    measurementBasis,
    system,
    finish,
    onError,
    analyzeProgress,
  ]);

  const runTakeoff = useCallback(async () => {
    if (!pdfFile || !analysis) {
      toast.error("Analyze the drawing first.");
      return;
    }
    const rooms = answers.rooms_to_price;
    if (Array.isArray(rooms) && rooms.length === 0) {
      toast.error("Select at least one room to price.");
      return;
    }

    setLoading(true);
    onError(null);
    takeoffProgress.start();
    toast.message("Building takeoff from your answers...");
    try {
      const form = new FormData();
      form.append("file", pdfFile);
      form.append("phase", "takeoff");
      form.append("price_list_id", priceListId);
      if (projectName.trim()) form.append("project_name", projectName.trim());
      form.append("measurement_unit", measurementUnit);
      form.append("measurement_basis", measurementBasis);
      form.append("system", system);
      form.append("finish", finish);
      form.append("billing_mode", "ai_bom");
      form.append("analysis_json", JSON.stringify(analysis));
      form.append("answers_json", JSON.stringify(answers));
      form.append("prompt", "");

      const res = await apiFetch("/api/import-design-pdf", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          friendlyImportError(data.error ?? `Import failed (${res.status})`),
        );
      }
      const meta = data as ImportApiResponse;
      setLastMeta(meta);
      setStep("done");
      takeoffProgress.finish(true, "Draft estimate ready.");
      toast.success(
        `Draft ready · ${meta.estimate.currency} ${meta.estimate.total_net.toLocaleString()}`,
      );
      onImported(meta.request, meta);
    } catch (e) {
      const msg =
        e instanceof Error ? friendlyImportError(e.message) : "Import failed";
      takeoffProgress.finish(false);
      onError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [
    pdfFile,
    analysis,
    answers,
    priceListId,
    projectName,
    measurementUnit,
    measurementBasis,
    system,
    finish,
    onError,
    onImported,
    takeoffProgress,
  ]);

  const modelHint = useMemo(() => {
    if (analyzeModel && takeoffModel && analyzeModel !== takeoffModel) {
      return `Analyze: ${analyzeModel} · Takeoff: ${takeoffModel}`;
    }
    return takeoffModel || analyzeModel || null;
  }, [analyzeModel, takeoffModel]);

  return (
    <div className="max-w-xl space-y-5">
      <ImportProgress {...progress} />

      <div>
        <h2 className="text-base font-semibold">PDF → estimate</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          1) Analyze the drawing · 2) Answer what you need · 3) Build the draft
        </p>
        {modelHint ? (
          <p className="mt-1 text-[11px] text-[var(--muted)]">{modelHint}</p>
        ) : null}
      </div>

      {/* Step indicator */}
      <ol className="flex flex-wrap gap-2 text-xs">
        {(
          [
            ["upload", "1. Drawing"],
            ["questions", "2. Your answers"],
            ["done", "3. Draft"],
          ] as const
        ).map(([id, label]) => (
          <li
            key={id}
            className={`rounded-full px-2.5 py-1 ${
              step === id
                ? "bg-[var(--primary)] text-white"
                : "bg-[#eef2f6] text-[var(--muted)]"
            }`}
          >
            {label}
          </li>
        ))}
      </ol>

      {step === "upload" && (
        <>
          <fieldset className="space-y-2">
            <legend className="field-label mb-0 flex items-center">
              Catalog
              <HelpTip text="Used to match parts after you answer. Prices stay in the software." />
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 ${
                  isMobilstella
                    ? "border-[var(--primary)] bg-[#eef4fa]"
                    : "border-[var(--border)] bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">Mobilstella</span>
                  <input
                    type="radio"
                    name="pdf-catalog"
                    checked={isMobilstella}
                    onChange={() => onCatalogChange("mobilstella-kreo-2026")}
                  />
                </div>
              </label>
              <label
                className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 ${
                  !isMobilstella
                    ? "border-[var(--primary)] bg-[#eef4fa]"
                    : "border-[var(--border)] bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">SCENIKA</span>
                  <input
                    type="radio"
                    name="pdf-catalog"
                    checked={!isMobilstella}
                    onChange={() => onCatalogChange("scenika-2023-10")}
                  />
                </div>
              </label>
            </div>
          </fieldset>

          <label className="block space-y-2">
            <span className="field-label">Drawing PDF</span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              className="field-control file:mr-3 file:rounded-md file:border-0 file:bg-[#eef2f6] file:px-3 file:py-1.5 file:text-sm file:font-medium"
              onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
            />
            {pdfFile ? (
              <p className="text-xs text-[var(--muted)]">{pdfFile.name}</p>
            ) : null}
          </label>

          <label className="block space-y-2">
            <span className="field-label">Project name (optional)</span>
            <input
              className="field-control"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="From PDF if empty"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={runAnalyze}
              disabled={loading || !pdfFile || !aiReady}
              className="btn-accent"
            >
              {loading ? "Analyzing..." : "Analyze drawing"}
            </button>
          </div>
        </>
      )}

      {step === "questions" && analysis && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-[#f8fafc] p-4 text-sm">
            <p className="font-medium">What we found</p>
            <p className="mt-1 text-[var(--muted)]">{analysis.project_summary}</p>
            <p className="mt-2 text-xs text-[var(--muted)]">
              Type: {analysis.drawing_type} · Units: {analysis.units_detected} ·
              Confidence: {analysis.confidence}
            </p>
            {analysis.rooms_found.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-xs text-[var(--muted)]">
                {analysis.rooms_found.map((r) => (
                  <li key={r.room}>
                    {r.room}
                    {r.page_hint ? ` (${r.page_hint})` : ""}
                  </li>
                ))}
              </ul>
            )}
            {analysis.warnings.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-xs text-[var(--warn)]">
                {analysis.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-4 rounded-xl border border-[var(--border)] p-4">
            <p className="text-sm font-semibold">What do you need?</p>
            {analysis.questions.map((q) => (
              <QuestionField
                key={q.id}
                q={q}
                value={answers[q.id]}
                onChange={(v) => setAnswers((prev) => ({ ...prev, [q.id]: v }))}
              />
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => {
                setStep("upload");
                setAnalysis(null);
              }}
            >
              Back
            </button>
            <button
              type="button"
              className="btn-accent"
              disabled={loading}
              onClick={runTakeoff}
            >
              {loading ? "Building estimate..." : "Build estimate"}
            </button>
          </div>
        </div>
      )}

      {(step === "done" || lastMeta) && lastMeta && (
        <div className="rounded-xl border border-[var(--border)] bg-[#f8fafc] p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-900">
              Draft
            </span>
            <span>
              {lastMeta.estimate.currency}{" "}
              {lastMeta.estimate.total_net.toLocaleString()}
            </span>
          </div>
          {(lastMeta.accuracy || lastMeta.takeoff?.accuracy) && (
            <p className="mt-2 text-xs text-[var(--muted)]">
              Confidence{" "}
              {(lastMeta.accuracy || lastMeta.takeoff?.accuracy)
                ?.estimated_takeoff_reliability_pct}
              %
            </p>
          )}
          <ul className="mt-2 list-disc pl-5 text-xs text-[var(--muted)]">
            {lastMeta.closets.map((c) => (
              <li key={c.room}>
                {c.room} — {c.lineCount} items
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn-secondary mt-3 py-1.5 text-xs"
            onClick={() => {
              setStep("upload");
              setAnalysis(null);
              setLastMeta(null);
            }}
          >
            Start over
          </button>
        </div>
      )}

      <details className="rounded-xl border border-[var(--border)] px-4 py-3">
        <summary className="cursor-pointer text-sm text-[var(--muted)]">
          Options
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="field-label">Units</span>
            <select
              className="field-control"
              value={measurementUnit}
              onChange={(e) =>
                setMeasurementUnit(e.target.value as "mm" | "cm" | "in")
              }
            >
              <option value="mm">mm</option>
              <option value="cm">cm</option>
              <option value="in">in</option>
            </select>
          </label>
          <label className="block">
            <span className="field-label">Size basis</span>
            <select
              className="field-control"
              value={measurementBasis}
              onChange={(e) =>
                setMeasurementBasis(
                  e.target.value as "finished" | "panel" | "opening",
                )
              }
            >
              <option value="panel">Panel</option>
              <option value="finished">Finished</option>
              <option value="opening">Opening</option>
            </select>
          </label>
          <label className="block">
            <span className="field-label">Finish</span>
            <select
              className="field-control"
              value={finish}
              onChange={(e) =>
                setFinish(e.target.value as "melamine" | "lacquered")
              }
            >
              <option value="melamine">Melamine</option>
              <option value="lacquered">Lacquered</option>
            </select>
          </label>
          {isMobilstella ? (
            <label className="block">
              <span className="field-label">System</span>
              <select
                className="field-control"
                value={system}
                onChange={(e) =>
                  setSystem(e.target.value as "with_panels" | "without_panels")
                }
              >
                <option value="with_panels">With panels</option>
                <option value="without_panels">Without panels</option>
              </select>
            </label>
          ) : null}
        </div>
      </details>
    </div>
  );
}
