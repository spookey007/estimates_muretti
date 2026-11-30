"use client";

import { apiFetch } from "@/lib/client/api-fetch";
import { HelpTip } from "@/components/ui/HelpTip";
import { ImportProgress } from "@/components/ui/ImportProgress";
import { useImportProgress } from "@/hooks/useImportProgress";
import type { EstimateRequest, EstimateResponse } from "@/lib/types";
import { useCallback, useState } from "react";
import { toast } from "sonner";

type VendorApiResponse = {
  request: EstimateRequest;
  estimate: EstimateResponse;
  warnings: string[];
  source?: string;
  mode?: string;
  price_list_id?: string;
  use_anne_internal_list?: boolean;
  quote_count?: number;
  quotes?: {
    reference: string;
    public_price_eur: number | null;
    net_price_eur: number | null;
    line_count: number;
  }[];
  error?: string;
};

type PriceListId = "mobilstella-kreo-2026" | "scenika-2023-10";
type SourceId = "italy" | "ecad" | "internal_csv" | "estimate_csv";

export function VendorQuoteImport({
  onImported,
  onError,
}: {
  onImported: (request: EstimateRequest, meta: VendorApiResponse) => void;
  onError: (message: string | null) => void;
}) {
  const [priceListId, setPriceListId] =
    useState<PriceListId>("mobilstella-kreo-2026");
  const [files, setFiles] = useState<FileList | null>(null);
  const [source, setSource] = useState<SourceId>("italy");
  const [mode, setMode] = useState<"room_billing" | "bom_lines">("room_billing");
  const [useSavedRoomPackages, setUseSavedRoomPackages] = useState(false);
  const [includeInstall, setIncludeInstall] = useState(false);
  const [includeSpecialtyClosets, setIncludeSpecialtyClosets] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [loading, setLoading] = useState(false);
  const [lastMeta, setLastMeta] = useState<VendorApiResponse | null>(null);
  const { progress, start: startProgress, finish: finishProgress } =
    useImportProgress("quote");

  const isMobilstella = priceListId === "mobilstella-kreo-2026";

  const onCatalogChange = (id: PriceListId) => {
    setPriceListId(id);
    setFiles(null);
    if (id === "scenika-2023-10") {
      setSource("estimate_csv");
    } else if (source === "estimate_csv") {
      setSource("italy");
    }
  };

  const runImport = useCallback(async () => {
    if (!files || files.length === 0) {
      const msg = "Choose a file.";
      onError(msg);
      toast.error(msg);
      return;
    }
    setLoading(true);
    onError(null);
    setLastMeta(null);
    startProgress();
    toast.message("Importing vendor quote…");
    try {
      const form = new FormData();
      for (const f of Array.from(files)) form.append("file", f);
      form.append("price_list_id", priceListId);
      form.append("source", source);
      form.append("mode", mode);
      form.append(
        "use_anne_internal_list",
        useSavedRoomPackages ? "true" : "false",
      );
      form.append("include_install", includeInstall ? "true" : "false");
      form.append(
        "include_dallagnese",
        includeSpecialtyClosets ? "true" : "false",
      );
      if (projectName.trim()) form.append("project_name", projectName.trim());

      const res = await apiFetch("/api/import-vendor-quote", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as VendorApiResponse;
      if (!res.ok) {
        throw new Error(data.error ?? `Import failed (${res.status})`);
      }
      setLastMeta(data);
      finishProgress(true, "Quote priced.");
      toast.success(
        `Import done · ${data.estimate.currency} ${data.estimate.total_net.toLocaleString()}`,
      );
      onImported(data.request, data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Import failed";
      finishProgress(false);
      onError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [
    files,
    priceListId,
    source,
    mode,
    useSavedRoomPackages,
    includeInstall,
    includeSpecialtyClosets,
    projectName,
    onImported,
    onError,
    startProgress,
    finishProgress,
  ]);

  const fileLabel =
    source === "estimate_csv"
      ? "Estimate CSV"
      : source === "internal_csv"
        ? "Room price CSV"
        : source === "italy"
          ? "Italy PDF"
          : "ECAD PDF";

  return (
    <div className="max-w-xl space-y-5">
      <ImportProgress {...progress} />
      <div>
        <h2 className="text-base font-semibold">Vendor quotes</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Import a quote or BOM for the catalog you are pricing.
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="field-label mb-0 flex items-center">
          Catalog
          <HelpTip text="Sources below change with the catalog. Mobilstella can use Italy/ECAD PDFs; SCENIKA uses estimate CSV." />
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
                name="billing-catalog"
                checked={isMobilstella}
                onChange={() => onCatalogChange("mobilstella-kreo-2026")}
              />
            </div>
            <span className="text-xs text-[var(--muted)]">2026 price list</span>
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
                name="billing-catalog"
                checked={!isMobilstella}
                onChange={() => onCatalogChange("scenika-2023-10")}
              />
            </div>
            <span className="text-xs text-[var(--muted)]">10/2023 price list</span>
          </label>
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="field-label mb-0">Source</legend>
        {isMobilstella ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                {
                  id: "italy" as const,
                  title: "Italy PDF",
                  desc: "Mobilstella proforma",
                },
                {
                  id: "ecad" as const,
                  title: "ECAD PDF",
                  desc: "Order / estimate",
                },
                {
                  id: "internal_csv" as const,
                  title: "Room CSV",
                  desc: "Room totals",
                },
                {
                  id: "estimate_csv" as const,
                  title: "Estimate CSV",
                  desc: "SKU / role lines",
                },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 ${
                  source === opt.id
                    ? "border-[var(--primary)] bg-[#eef4fa]"
                    : "border-[var(--border)] bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{opt.title}</span>
                  <input
                    type="radio"
                    name="vendor-source"
                    checked={source === opt.id}
                    onChange={() => setSource(opt.id)}
                  />
                </div>
                <span className="text-xs text-[var(--muted)]">{opt.desc}</span>
              </label>
            ))}
          </div>
        ) : (
          <label
            className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 border-[var(--primary)] bg-[#eef4fa]`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Estimate CSV</span>
              <input type="radio" name="vendor-source" checked readOnly />
            </div>
            <span className="text-xs text-[var(--muted)]">
              SCENIKA lines (line_id, room, role, h, l, d, …)
            </span>
          </label>
        )}
      </fieldset>

      <label className="block space-y-2">
        <span className="field-label flex items-center">
          {fileLabel}
          <HelpTip
            text={
              source === "estimate_csv"
                ? "Same format as the CSV tab / Help templates for SCENIKA."
                : source === "italy"
                  ? "Mobilstella PUBLIC or net proforma PDF."
                  : source === "ecad"
                    ? "ECAD / Evolution estimate PDF with EUR totals."
                    : "CSV with room names and list EUR (or client USD)."
            }
          />
        </span>
        <input
          type="file"
          multiple={source === "italy" || source === "ecad"}
          accept={
            source === "estimate_csv" || source === "internal_csv"
              ? ".csv,text/csv"
              : ".pdf,.txt,application/pdf,text/plain"
          }
          className="field-control file:mr-3 file:rounded-md file:border-0 file:bg-[#eef2f6] file:px-3 file:py-1.5 file:text-sm file:font-medium"
          onChange={(e) => setFiles(e.target.files)}
        />
      </label>

      <label className="block space-y-2">
        <span className="field-label">Project name</span>
        <input
          className="field-control"
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
          placeholder="Optional"
        />
      </label>

      {isMobilstella && (source === "italy" || source === "ecad") && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-2">
            <span className="field-label flex items-center">
              Import as
              <HelpTip text="Room totals = one line per quote. SKU lines = parts when the PDF lists them." />
            </span>
            <select
              className="field-control"
              value={mode}
              onChange={(e) =>
                setMode(e.target.value as "room_billing" | "bom_lines")
              }
            >
              <option value="room_billing">Room totals</option>
              <option value="bom_lines">SKU lines</option>
            </select>
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input
              type="checkbox"
              checked={useSavedRoomPackages}
              onChange={(e) => setUseSavedRoomPackages(e.target.checked)}
            />
            <span className="flex items-center">
              Prefer saved room packages
              <HelpTip text="If a room name matches a package in the commercial profile, use that list EUR." />
            </span>
          </label>
        </div>
      )}

      {isMobilstella && source !== "estimate_csv" && (
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeInstall}
              onChange={(e) => setIncludeInstall(e.target.checked)}
            />
            <span className="flex items-center">
              Add install
              <HelpTip text="Adds install from the commercial profile when configured." />
            </span>
          </label>
          {source === "internal_csv" && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeSpecialtyClosets}
                onChange={(e) => setIncludeSpecialtyClosets(e.target.checked)}
              />
              <span className="flex items-center">
                Specialty closets
                <HelpTip text="Include non-Mobilstella closet rows from the CSV when present." />
              </span>
            </label>
          )}
        </div>
      )}

      <button
        type="button"
        className="btn-accent"
        disabled={loading || !files?.length}
        onClick={runImport}
      >
        {loading ? "Pricing…" : "Import & price"}
      </button>

      {lastMeta && (
        <div className="rounded-xl border border-[var(--border)] bg-[#f8fafc] p-4 text-sm">
          <p>
            <strong>{lastMeta.request.lines.length}</strong> lines ·{" "}
            <strong>
              {lastMeta.estimate.currency}{" "}
              {lastMeta.estimate.total_net.toLocaleString()}
            </strong>
            {lastMeta.estimate.price_list_label ? (
              <span className="text-[var(--muted)]">
                {" "}
                · {lastMeta.estimate.price_list_label}
              </span>
            ) : null}
          </p>
          {lastMeta.quotes && lastMeta.quotes.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-[var(--muted)]">
              {lastMeta.quotes.map((q) => (
                <li key={q.reference}>
                  {q.reference}: EUR {q.public_price_eur ?? "—"} (
                  {q.line_count} lines)
                </li>
              ))}
            </ul>
          )}
          {lastMeta.warnings?.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-[var(--warn)]">
              {lastMeta.warnings.slice(0, 8).map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
