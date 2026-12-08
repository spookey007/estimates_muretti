"use client";

import { Modal } from "@/components/ost/bits";
import { renderEstimateImages, type MarkBox } from "@/components/ost/estimate-sheet-images";
import { apiFetch } from "@/lib/client/api-fetch";
import { downloadTakeoffEstimatePdf } from "@/lib/pdf/download-takeoff-estimate-pdf";
import { formatFeet, money } from "@/ost/measure";
import { PRICE_GROUPS } from "@/ost/price-groups";
import type { EstimateScope, GuidedPayload, PageStudy, ScopeItem } from "@/ost/estimate-guide";
import { toast } from "sonner";
import { useEffect, useState } from "react";

type GuideView = {
  id: string;
  bidId: string;
  pageId: string;
  pageLabel: string;
  name: string;
  status: "idle" | "running" | "ready" | "failed";
  activeStep: string;
  error: string;
  payload: GuidedPayload;
  updatedAt: string;
};

export function EstimateGuide({
  bidId,
  bidName,
  page,
  pdfBytes,
  highlight,
  hidden = false,
  onClose,
  onAside,
}: {
  bidId: string;
  bidName: string;
  page: { id: string; label: string; width: number; height: number; pdfPageIndex: number | null } | null;
  pdfBytes: Uint8Array | null;
  highlight: MarkBox | null;
  hidden?: boolean;
  onClose: () => void;
  onAside: () => void;
}) {
  const [estimates, setEstimates] = useState<GuideView[]>([]);
  const [current, setCurrent] = useState<GuideView | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState("Estimate 1");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [scopeName, setScopeName] = useState("Area 1");
  const [scopeNote, setScopeNote] = useState("");
  const [scopeGroups, setScopeGroups] = useState<string[]>(["1"]);

  useEffect(() => {
    const controller = new AbortController();
    void loadList(bidId, controller.signal).then((rows) => {
      if (!controller.signal.aborted && rows) setEstimates(rows);
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
    });
    return () => controller.abort();
  }, [bidId]);

  const currentId = current?.id ?? "";
  const currentStatus = current?.status ?? "";
  useEffect(() => {
    if (!currentId || currentStatus !== "running") return;
    const timer = window.setInterval(() => {
      void refresh(currentId).then((next) => {
        if (next) {
          setCurrent(next);
          setEstimates((rows) => [next, ...rows.filter((row) => row.id !== next.id)]);
        }
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [currentId, currentStatus]);

  const running = current?.status === "running";
  const study = current?.payload.study ?? null;

  async function analyze() {
    if (!page?.pdfPageIndex || !pdfBytes) {
      toast.error("Import a plan PDF, then open the sheet you want priced.");
      return;
    }
    setBusy(true);
    try {
      const images = await renderEstimateImages(pdfBytes, page.pdfPageIndex, page, null);
      const estimate = await send({
        action: "study",
        id: current?.id,
        bidId,
        pageId: page.id,
        pageLabel: page.label,
        name: name.trim() || "Estimate",
        note,
        family: /vanity/i.test(page.label) ? "vanity" : "kitchen",
        images,
      });
      setCurrent(estimate);
      setStep(1);
      toast.success("Studying this page.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The page could not be studied");
    } finally {
      setBusy(false);
    }
  }

  async function readScope(kind: "area" | "item", focus = "", box: MarkBox | null = highlight, scopeId = "", rerun = false, saved?: { name: string; instruction: string; groups: string[]; include: string[] }) {
    if (!page?.pdfPageIndex || !pdfBytes || !current) return;
    if (kind === "area" && !box && !rerun) {
      toast.error("Highlight an area on the sheet first, or choose a cabinet from the study.");
      return;
    }
    const groups = saved?.groups?.length ? saved.groups : scopeGroups;
    setBusy(true);
    try {
      const images = await renderEstimateImages(pdfBytes, page.pdfPageIndex, page, box);
      const estimate = await send({
        action: "scope",
        id: current.id,
        scopeId,
        rerun,
        name: saved?.name || scopeName.trim() || (kind === "item" ? focus : "Area"),
        instruction: saved ? saved.instruction : scopeNote,
        groups,
        include: saved?.include?.length ? saved.include : groups.slice(0, 1),
        kind,
        box,
        focus,
        images,
      });
      setCurrent(estimate);
      setStep(2);
      toast.success(kind === "item" ? "Reading that cabinet." : "Reading the marked area.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That area could not be read");
    } finally {
      setBusy(false);
    }
  }

  function editScope(scopeId: string, recipe: (scope: EstimateScope) => EstimateScope) {
    setCurrent((estimate) => estimate && ({
      ...estimate,
      payload: { ...estimate.payload, scopes: estimate.payload.scopes.map((scope) => scope.id === scopeId ? recipe(scope) : scope) },
    }));
  }

  async function price() {
    if (!current) return;
    setBusy(true);
    try {
      const estimate = await send({
        action: "price",
        id: current.id,
        name: name.trim() || current.name,
        copies: current.payload.copies,
        transportUsd: current.payload.transportUsd,
        scopes: current.payload.scopes,
      });
      setCurrent(estimate);
      setStep(3);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The price could not be calculated");
    } finally {
      setBusy(false);
    }
  }

  async function removeScope(scopeId: string) {
    if (!current) return;
    const estimate = await send({ action: "draft", id: current.id, removeScopeId: scopeId, scopes: current.payload.scopes });
    setCurrent(estimate);
  }

  const priceResult = current?.payload.price;
  const onThisPage = estimates.filter((estimate) => !page || estimate.pageId === page.id);

  function startFresh() {
    setCurrent(null);
    setName(`Estimate ${onThisPage.length + 1}`);
    setNote("");
    setStep(1);
  }

  async function rename(next: string) {
    if (!current || running) return;
    const trimmed = next.trim();
    if (!trimmed || trimmed === current.name) return;
    const estimate = await send({ action: "draft", id: current.id, name: trimmed });
    setCurrent(estimate);
    setEstimates((rows) => [estimate, ...rows.filter((row) => row.id !== estimate.id)]);
  }

  if (hidden) return null;

  return (
    <Modal title={current ? current.name : "Estimate"} subtitle={page ? page.label : "Open a page first."} onClose={onClose} wide footer={
      <>
        {step === 2 ? <button type="button" className="rounded-md border border-[#c5d0db] px-3 py-2 text-sm font-semibold text-[#17324d]" onClick={onAside}>Mark on the sheet</button> : null}
        {step > 1 ? <button type="button" className="rounded-md border border-[#c5d0db] px-3 py-2 text-sm font-semibold text-[#17324d]" onClick={() => setStep((value) => (value === 3 ? 2 : 1))}>Back</button> : null}
        {step === 1 ? <button type="button" className="rounded-md bg-[#17324d] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy || running || !page} onClick={() => void analyze()}>{running && current?.activeStep === "study" ? "Studying…" : current?.payload.study ? "Study this page again" : "Study this page"}</button> : null}
        {step === 2 && study ? <button type="button" className="rounded-md bg-[#17324d] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy || running || !highlight} onClick={() => void readScope("area")}>{running ? "Reading…" : "Read this area"}</button> : null}
        {step === 3 || (step === 2 && current?.payload.scopes.some((scope) => scope.status === "ready")) ? <button type="button" className="rounded-md bg-[#17324d] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy || running || !current?.payload.scopes.some((scope) => scope.items.length)} onClick={() => void price()}>Price the estimate</button> : null}
        {step === 1 && study ? <button type="button" className="rounded-md border border-[#17324d] px-3 py-2 text-sm font-semibold text-[#17324d]" onClick={() => setStep(2)}>Choose an area</button> : null}
        {current ? <button type="button" className="rounded-md border border-[#c5d0db] px-3 py-2 text-sm font-semibold text-[#17324d]" onClick={startFresh}>New estimate</button> : null}
      </>
    }>
      <div className="space-y-4 text-sm text-[#17324d]">
        <ol className="grid grid-cols-3 gap-2 text-xs">
          {["Study the page", "Read a mark", "Price each group"].map((label, index) => (
            <li key={label}>
              <button type="button" className={`w-full rounded-lg border px-2 py-2 text-left ${step === index + 1 ? "border-[#17324d] bg-[#17324d] text-white" : "border-[#d5dde6]"}`} onClick={() => setStep((index + 1) as 1 | 2 | 3)}>
                <span className="block font-semibold">{index + 1}. {label}</span>
              </button>
            </li>
          ))}
        </ol>
        {current?.error ? <p className="rounded-lg bg-[#fff1f2] px-3 py-2 text-xs text-[#9f1239]">{current.error}</p> : null}
        {running ? <p className="text-xs text-[#5c6f82]">{current?.activeStep.startsWith("scope:") ? "Reading the marked area. You can leave this open." : "Studying the whole page. You can leave this open."}</p> : null}

        {!current && onThisPage.length > 0 ? (
          <ul className="space-y-2">
            {onThisPage.map((estimate) => (
              <li key={estimate.id}>
                <button type="button" className="w-full rounded-xl border border-[#e1e7ee] px-3 py-2 text-left hover:border-[#17324d]" onClick={() => { setCurrent(estimate); setName(estimate.name); setNote(estimate.payload.note); setStep(estimate.payload.price ? 3 : estimate.payload.study ? 2 : 1); }}>
                  <span className="font-semibold">{estimate.name}</span>
                  <span className="mt-1 block text-xs text-[#5c6f82]">{estimate.pageLabel} · {estimate.status === "running" ? "Working" : estimate.payload.price ? "Priced" : estimate.payload.study ? "Studied" : "Draft"}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {step === 1 ? (
          <div className="space-y-3">
            <label className="block">Estimate name
              <input value={name} onChange={(event) => setName(event.target.value)} onBlur={() => void rename(name).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "The name could not be saved"))} className="mt-1 h-8 w-full rounded border border-[#c5d0db] px-2" />
            </label>
            <label className="block">What should this pass pay attention to?
              <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} placeholder="Example: this sheet is the kitchen elevations. Ignore the title block." className="mt-1 w-full rounded border border-[#c5d0db] px-2 py-1" />
            </label>
            {study ? <StudyReport study={study} onItem={(cabinet) => { setScopeName(cabinet.code || "Cabinet"); setScopeNote(`Count only ${cabinet.code} ${cabinet.where}. ${cabinet.evidence}`.trim()); setStep(2); }} /> : <p className="text-xs text-[#5c6f82]">The first step reads the whole page and saves what it finds. Later steps use that study, then only the area you highlight.</p>}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-3">
            {!study ? <p className="text-xs text-[#5c6f82]">Study the page before marking an area.</p> : null}
            <p className="text-xs leading-5 text-[#5c6f82]">Each pass sends one outlined part of this page, plus the study from step 1. Click the corners the same way you trace a ceiling, so the upper run can follow its own shape. The outline is only the image for the reader. It does not select a wall or add takeoff.</p>
            <label className="block">Area name
              <input value={scopeName} onChange={(event) => setScopeName(event.target.value)} placeholder="Lower cabinets" className="mt-1 h-8 w-full rounded border border-[#c5d0db] px-2" />
            </label>
            <label className="block">Instructions for this crop
              <textarea value={scopeNote} onChange={(event) => setScopeNote(event.target.value)} rows={3} placeholder="Count the base cabinets in this crop. Use the printed sizes." className="mt-1 w-full rounded border border-[#c5d0db] px-2 py-1" />
            </label>
            <div>
              <p className="text-xs font-semibold">Price group for this area</p>
              <GroupPicker groups={scopeGroups} exclusive onChange={setScopeGroups} />
              <p className="mt-1 text-[11px] text-[#5c6f82]">{PRICE_GROUPS.find((group) => group.id === scopeGroups[0])?.label}</p>
            </div>
            <p className="text-xs text-[#5c6f82]">{highlight ? "The outline is ready. Read this area, or mark the sheet again to draw a different shape." : "Mark on the sheet, then click the corners around the lower or upper cabinets. Click the first corner again to close the shape."}</p>
            <button type="button" className="rounded-md border border-[#17324d] px-3 py-1.5 text-xs font-semibold disabled:opacity-50" disabled={busy || running || !current} onClick={() => void readScope("item", `${scopeName}. ${scopeNote}`.trim(), null)}>Read one named item on the whole page</button>
            {current?.payload.scopes.map((scope) => (
              <ScopeCard key={scope.id} scope={scope} busy={busy || running} onRerun={() => void readScope(scope.kind, scope.focus, scope.box, scope.id, true, { name: scope.name, instruction: scope.instruction, groups: scope.groups, include: scope.include })} onRemove={() => void removeScope(scope.id)} onChange={(recipe) => editScope(scope.id, recipe)} />
            ))}
          </div>
        ) : null}

        {step === 3 && current ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <label>Kitchens
                <input type="number" min={1} value={current.payload.copies} onChange={(event) => setCurrent({ ...current, payload: { ...current.payload, copies: Math.max(1, Number(event.target.value) || 1) } })} className="mt-1 block h-8 w-24 rounded border border-[#c5d0db] px-2" />
              </label>
              <label>Shipping for the whole shipment, USD
                <input type="number" min={0} value={current.payload.transportUsd} onChange={(event) => setCurrent({ ...current, payload: { ...current.payload, transportUsd: Math.max(0, Number(event.target.value) || 0) } })} className="mt-1 block h-8 w-32 rounded border border-[#c5d0db] px-2" />
              </label>
            </div>
            <p className="text-xs text-[#5c6f82]">Each cabinet keeps its own price group. A second group is another finish of the same cabinet. Check it only when that finish should be added to the total. The first finish carries the volume.</p>
            {current.payload.scopes.filter((scope) => scope.items.length).map((scope) => (
              <ScopeCard key={scope.id} scope={scope} busy={busy || running} onRerun={() => void readScope(scope.kind, scope.focus, scope.box, scope.id, true, { name: scope.name, instruction: scope.instruction, groups: scope.groups, include: scope.include })} onRemove={() => void removeScope(scope.id)} onChange={(recipe) => editScope(scope.id, recipe)} />
            ))}
            {priceResult ? (
              <div className="rounded-xl border border-[#d5dde6] p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#5c6f82]">Proposal</p>
                <p className="text-xl font-semibold">{money(priceResult.proposalUsd, "USD")}</p>
                <p className="text-xs text-[#5c6f82]">With installation {money(priceResult.installedUsd, "USD")} · groups {priceResult.group}</p>
                <ul className="mt-2 space-y-1 text-xs">
                  {attachAreas(current.payload.scopes, priceResult.lines).map((line, index) => (
                    <li key={`${line.area}-${line.code}-${line.group}-${index}`} className="flex justify-between gap-3">
                      <span>{line.area ? `${line.area} · ` : ""}{line.qty} {line.name || line.code} {line.widthIn} in · group {line.group} · {line.detail}</span>
                      <span>{money(line.euroEach, "EUR")}</span>
                    </li>
                  ))}
                </ul>
                {priceResult.unmatched.length ? <p className="mt-2 text-xs text-[#9a3412]">{priceResult.unmatched.length} cabinet{priceResult.unmatched.length === 1 ? "" : "s"} could not be priced.</p> : null}
                <button type="button" className="mt-3 rounded-md border border-[#17324d] px-3 py-1.5 text-xs font-semibold" onClick={() => void downloadTakeoffEstimatePdf({
                  bidName,
                  pageLabel: current.pageLabel,
                  name: current.name,
                  when: new Date(current.updatedAt).toLocaleString(),
                  customPrompt: current.payload.note,
                  groupLabel: priceResult.group,
                  copies: priceResult.copies,
                  volumeM3: priceResult.volumeM3,
                  euro: priceResult.euro,
                  markedUpUsd: priceResult.markedUpUsd,
                  transportUsd: priceResult.transportUsd,
                  proposalUsd: priceResult.proposalUsd,
                  installedUsd: priceResult.installedUsd,
                  shopDrawingsUsd: priceResult.shopDrawingsUsd,
                  fieldMeasurementsUsd: priceResult.fieldMeasurementsUsd,
                  samplesUsd: priceResult.samplesUsd,
                  materialsUsd: priceResult.materialsUsd,
                  fabricationUsd: priceResult.fabricationUsd,
                  distributionUsd: priceResult.distributionUsd,
                  installationUsd: priceResult.installationUsd,
                  punchListUsd: priceResult.punchListUsd,
                  lines: attachAreas(current.payload.scopes, priceResult.lines).map((line) => ({ ...line, heightIn: line.heightIn, depthIn: line.depthIn, name: line.name, area: line.area, group: line.group })),
                  unmatched: priceResult.unmatched,
                  skipped: current.payload.scopes.flatMap((scope) => scope.skipped),
                })}>Open PDF</button>
              </div>
            ) : <p className="text-xs text-[#5c6f82]">Price the estimate after at least one area has been read.</p>}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function StudyReport({ study, onItem }: { study: PageStudy; onItem: (cabinet: PageStudy["cabinets"][number]) => void }) {
  const { areas, loose } = arrangeStudy(study);
  return (
    <div className="space-y-4 rounded-xl border border-[#d5dde6] p-3">
      <div>
        <p className="font-semibold text-[#17324d]">{study.pageKind || "Sheet"}</p>
        {study.summary ? <p className="mt-1 text-xs leading-5 text-[#334155]">{study.summary}</p> : null}
      </div>
      {areas.map((area) => (
        <section key={`${area.name}-${area.where}`} className="space-y-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6f82]">Elevation</p>
            <h3 className="text-sm font-semibold text-[#17324d]">{area.name}</h3>
            {area.where ? <p className="text-xs text-[#334155]">{area.where}</p> : null}
            {area.notes ? <p className="mt-1 text-xs leading-5 text-[#5c6f82]">{area.notes}</p> : null}
          </div>
          {area.cabinets.length ? <CabinetList cabinets={area.cabinets} areaName={area.name} onItem={onItem} /> : <p className="text-xs text-[#5c6f82]">No cabinet front is listed for this elevation.</p>}
        </section>
      ))}
      {loose.length ? (
        <section className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6f82]">{areas.length ? "Also on this sheet" : "Cabinets"}</p>
          <CabinetList cabinets={loose} areaName="" onItem={onItem} />
        </section>
      ) : null}
      {study.openings.length ? (
        <section>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6f82]">Openings</p>
          <ul className="mt-1 space-y-1 text-xs leading-5 text-[#334155]">
            {study.openings.map((opening) => <li key={`${opening.label}-${opening.where}`}>{opening.label}{opening.where ? ` — ${opening.where}` : ""}</li>)}
          </ul>
        </section>
      ) : null}
      {study.skipped.length ? (
        <section>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6f82]">Left out</p>
          <ul className="mt-1 space-y-1 text-xs leading-5 text-[#334155]">
            {study.skipped.map((item) => <li key={`${item.label}-${item.reason}`}>{item.label}{item.reason ? ` — ${item.reason}` : ""}</li>)}
          </ul>
        </section>
      ) : null}
      {study.questions.length ? (
        <div className="rounded-lg bg-[#fff7ed] px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#9a3412]">Check before pricing</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-[#9a3412]">
            {study.questions.map((question) => <li key={question}>{question}</li>)}
          </ul>
        </div>
      ) : null}
      {study.cabinets.length ? <p className="text-[11px] text-[#5c6f82]">Click a cabinet to count that item in the next step.</p> : null}
    </div>
  );
}

function CabinetList({ cabinets, areaName, onItem }: { cabinets: PageStudy["cabinets"]; areaName: string; onItem: (cabinet: PageStudy["cabinets"][number]) => void }) {
  return (
    <ul className="divide-y divide-[#e6ebf0] overflow-hidden rounded-lg border border-[#e6ebf0]">
      {cabinets.map((cabinet, index) => {
        const size = cabinetSize(cabinet);
        const place = placeLabel(cabinet.where, areaName);
        return (
          <li key={`${cabinet.code}-${cabinet.where}-${index}`}>
            <button type="button" className="grid w-full gap-0.5 px-3 py-2 text-left hover:bg-[#f4f7fa]" onClick={() => onItem(cabinet)}>
              <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="text-xs font-semibold text-[#17324d]">{cabinet.qty || 1} {cabinet.code || "Cabinet"}</span>
                <span className="text-xs text-[#334155]">{size || "Size not printed"}</span>
              </span>
              {place ? <span className="text-[11px] leading-4 text-[#5c6f82]">{place}</span> : null}
              {cabinet.evidence ? <span className="text-[11px] leading-4 text-[#5c6f82]">Read on the sheet: {cabinet.evidence}</span> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function arrangeStudy(study: PageStudy): { areas: (PageStudy["areas"][number] & { cabinets: PageStudy["cabinets"] })[]; loose: PageStudy["cabinets"] } {
  const areas = study.areas.map((area) => ({ ...area, cabinets: [] as PageStudy["cabinets"] }));
  const loose: PageStudy["cabinets"] = [];
  for (const cabinet of study.cabinets) {
    const where = cabinet.where.toLowerCase();
    let best = -1;
    let bestLength = 0;
    areas.forEach((area, index) => {
      const name = area.name.trim().toLowerCase();
      if (name.length > bestLength && where.includes(name)) {
        best = index;
        bestLength = name.length;
      }
    });
    if (best >= 0) areas[best].cabinets.push(cabinet);
    else loose.push(cabinet);
  }
  return { areas, loose };
}

function cabinetSize(cabinet: PageStudy["cabinets"][number]): string {
  const parts: string[] = [];
  if (cabinet.widthIn) parts.push(`${formatFeet(cabinet.widthIn / 12)} wide`);
  if (cabinet.heightIn) parts.push(`${formatFeet(cabinet.heightIn / 12)} high`);
  if (cabinet.depthIn) parts.push(`${formatFeet(cabinet.depthIn / 12)} deep`);
  if (cabinet.detail) parts.push(cabinet.detail);
  return parts.join(" · ");
}

function placeLabel(where: string, areaName: string): string {
  const name = areaName.trim();
  if (!name) return where.trim();
  const rest = where.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "").replace(/^[\s,·\-–—:]+/, "").trim();
  return rest;
}

function ScopeCard({ scope, busy, onRerun, onRemove, onChange }: { scope: EstimateScope; busy: boolean; onRerun: () => void; onRemove: () => void; onChange: (recipe: (scope: EstimateScope) => EstimateScope) => void }) {
  return (
    <section className="rounded-xl border border-[#d5dde6] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{scope.name}</p>
        <span className="text-xs text-[#5c6f82]">{scope.status === "failed" ? scope.error : scope.status === "ready" ? `${scope.items.length} cabinets` : "Waiting"}</span>
      </div>
      {scope.items.map((item, index) => (
        <div key={`${item.code}-${index}`} className="mt-2">
          <p className="text-xs">{item.qty} {item.code} {item.widthIn} in {item.detail} {item.evidence}</p>
          <GroupPicker groups={item.groups} include={item.include} onChange={(groups) => onChange((current) => ({ ...current, items: current.items.map((row, rowIndex) => rowIndex === index ? retag(row, groups, row.include.filter((group) => groups.includes(group))) : row) }))} onInclude={(include) => onChange((current) => ({ ...current, items: current.items.map((row, rowIndex) => rowIndex === index ? { ...row, include } : row) }))} />
        </div>
      ))}
      <div className="mt-2 flex gap-3 text-xs">
        <button type="button" className="font-semibold text-[#1e4d7b] disabled:opacity-50" disabled={busy} onClick={onRerun}>Read again</button>
        <button type="button" className="font-semibold text-[#9f1239] disabled:opacity-50" disabled={busy} onClick={onRemove}>Remove</button>
      </div>
    </section>
  );
}

function GroupPicker({ groups, include, exclusive, onChange, onInclude }: { groups: string[]; include?: string[]; exclusive?: boolean; onChange: (groups: string[]) => void; onInclude?: (include: string[]) => void }) {
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {PRICE_GROUPS.map((group) => {
        const selected = groups.includes(group.id);
        const counted = include ? include.includes(group.id) : selected;
        return (
          <button key={group.id} type="button" title={group.label} className={`rounded-full border px-2 py-0.5 text-[11px] ${selected ? counted || !include ? "border-[#17324d] bg-[#17324d] text-white" : "border-[#17324d] text-[#17324d]" : "border-[#d5dde6] text-[#5c6f82]"}`} onClick={() => {
            if (exclusive) {
              onChange([group.id]);
              return;
            }
            if (!selected) {
              const next = groups.concat(group.id);
              onChange(next);
              if (onInclude && include && include.length === 0) onInclude([group.id]);
              return;
            }
            if (onInclude && include) {
              const nextInclude = include.includes(group.id) ? include.filter((item) => item !== group.id) : include.concat(group.id);
              if (nextInclude.length === 0) return;
              onInclude(nextInclude);
              return;
            }
            if (groups.length === 1) return;
            onChange(groups.filter((item) => item !== group.id));
          }}>{group.id}</button>
        );
      })}
    </div>
  );
}

function attachAreas<T extends { code: string; widthIn: number; qty: number; group?: string; area?: string }>(scopes: EstimateScope[], lines: T[]): T[] {
  if (lines.length > 0 && lines.every((line) => line.area)) return lines;
  const expected: { area: string; code: string; qty: number; group: string }[] = [];
  for (const scope of scopes) {
    if (scope.status !== "ready") continue;
    for (const item of scope.items) {
      const groups = item.include.length ? item.include : item.groups.slice(0, 1);
      for (const group of groups) expected.push({ area: scope.name || "Area", code: item.code.trim().toUpperCase(), qty: item.qty, group });
    }
  }
  const used = new Set<number>();
  const labeled: T[] = [];
  for (const want of expected) {
    const index = lines.findIndex((line, lineIndex) => !used.has(lineIndex) && line.code.trim().toUpperCase() === want.code && line.qty === want.qty && (line.group || "") === want.group);
    if (index < 0) continue;
    used.add(index);
    labeled.push({ ...lines[index], area: lines[index].area || want.area });
  }
  if (labeled.length === lines.length) return labeled;
  if (expected.length === lines.length) return lines.map((line, index) => ({ ...line, area: line.area || expected[index]?.area || "Area" }));
  return lines;
}

function retag(item: ScopeItem, groups: string[], include: string[]): ScopeItem {
  const counted = include.filter((group) => groups.includes(group));
  return { ...item, groups, include: counted.length ? counted : groups.slice(0, 1) };
}

async function loadList(bidId: string, signal: AbortSignal): Promise<GuideView[] | null> {
  const response = await apiFetch(`/api/ost/estimates?bidId=${encodeURIComponent(bidId)}`, { signal, cache: "no-store" });
  if (!response.ok) return null;
  const payload = await response.json().catch(() => null) as { estimates?: GuideView[] } | null;
  return payload?.estimates ?? [];
}

async function refresh(id: string): Promise<GuideView | null> {
  const response = await apiFetch(`/api/ost/estimates?id=${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!response.ok) return null;
  const payload = await response.json().catch(() => null) as { estimate?: GuideView } | null;
  return payload?.estimate ?? null;
}

async function send(body: Record<string, unknown>): Promise<GuideView> {
  const response = await apiFetch("/api/ost/estimates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null) as { estimate?: GuideView; error?: string } | null;
  if (!response.ok || !payload?.estimate) throw new Error(payload?.error || "The estimate could not be saved");
  return payload.estimate;
}
