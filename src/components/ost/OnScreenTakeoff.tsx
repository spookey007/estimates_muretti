"use client";

import { AiInbox } from "@/components/ost/AiInbox";
import { MenuPanel, Modal, Pager, ScreenFallback, usePage } from "@/components/ost/bits";
import { Icon } from "@/components/ost/icons";
import { apiFetch } from "@/lib/client/api-fetch";
import type { AiJob } from "@/ost/ai-job";
import { applyAiToBid } from "@/ost/apply-ai";
import type { StudioTool } from "@/components/ost/PlanStage";
import type { StudioHandle } from "@/components/ost/TakeoffStudio";
import { demoBid } from "@/ost/demo-bid";
import { takeoffCsv, workbookHtml, worksheetCsv } from "@/ost/export-report";
import { cloneCondition } from "@/ost/project";
import { downloadText, insertConditions, loadOst, persistOst, saveOstRemote, useOst } from "@/ost/store";
import { BASE_VIEW, type Bid } from "@/ost/types";
import { toast } from "sonner";
import { AnimatePresence, motion } from "framer-motion";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

const TakeoffStudio = lazy(() => import("@/components/ost/TakeoffStudio").then((mod) => ({ default: mod.TakeoffStudio })));
const EstimateSheet = lazy(() => import("@/components/ost/EstimateSheet").then((mod) => ({ default: mod.EstimateSheet })));
const SummarySheet = lazy(() => import("@/components/ost/SummarySheet").then((mod) => ({ default: mod.SummarySheet })));
const GuideBook = lazy(() => import("@/components/ost/GuideBook").then((mod) => ({ default: mod.GuideBook })));
const ConditionDialog = lazy(() => import("@/components/ost/ConditionDialog").then((mod) => ({ default: mod.ConditionDialog })));
const CoverSheetDialog = lazy(() => import("@/components/ost/CoverSheetDialog").then((mod) => ({ default: mod.CoverSheetDialog })));
const MastersDialog = lazy(() => import("@/components/ost/MastersDialog").then((mod) => ({ default: mod.MastersDialog })));

type Screen = "bids" | "image" | "takeoff" | "worksheet" | "summary" | "guide" | "express";

export function OnScreenTakeoff() {
  const ready = useOst((state) => state.ready);
  const bids = useOst((state) => state.bids);
  const masters = useOst((state) => state.masters);
  const styleSets = useOst((state) => state.styleSets);
  const employees = useOst((state) => state.employees);
  const statuses = useOst((state) => state.statuses);
  const conditionTypes = useOst((state) => state.conditionTypes);
  const defaultLayers = useOst((state) => state.defaultLayers);
  const options = useOst((state) => state.options);
  const activeBidId = useOst((state) => state.activeBidId);
  const revisions = useOst((state) => state.revisions);
  const createBid = useOst((state) => state.createBid);
  const deleteBid = useOst((state) => state.deleteBid);
  const duplicateBid = useOst((state) => state.duplicateBid);
  const setActive = useOst((state) => state.setActive);
  const replaceBid = useOst((state) => state.replaceBid);
  const deleteMaster = useOst((state) => state.deleteMaster);
  const deleteStyleSet = useOst((state) => state.deleteStyleSet);
  const saveStyleSet = useOst((state) => state.saveStyleSet);
  const [screen, setScreen] = useState<Screen>("bids");
  const [viewId, setViewId] = useState(BASE_VIEW);
  const [cover, setCover] = useState(false);
  const [conditionId, setConditionId] = useState<string | null | undefined>(undefined);
  const [library, setLibrary] = useState(false);
  const [mastersOpen, setMastersOpen] = useState(false);
  const [pendingTool, setPendingTool] = useState<StudioTool | null>(null);
  const [query, setQuery] = useState("");
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [saveLabel, setSaveLabel] = useState("Saved");
  const [aiJobs, setAiJobs] = useState<AiJob[]>([]);
  const [focusPage, setFocusPage] = useState<{ id: string; token: number } | null>(null);
  const seenJobs = useRef(new Map<string, AiJob["status"]>());
  const studioRef = useRef<StudioHandle>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const bid = bids.find((item) => item.id === activeBidId) ?? null;
  const view = bid && viewId !== BASE_VIEW && bid.children.some((child) => child.id === viewId) ? viewId : BASE_VIEW;

  const refreshAi = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await apiFetch("/api/ost/ai-jobs", { signal, cache: "no-store" });
      if (!response.ok || signal?.aborted) return;
      const payload = await response.json().catch(() => null) as { jobs?: AiJob[] } | null;
      const next = payload?.jobs ?? [];
      if (signal?.aborted) return;
      setAiJobs(next);
      for (const job of next) {
        const previous = seenJobs.current.get(job.id);
        if (previous === "running" && job.status === "ready") toast.success(`AI finished ${job.pageLabel || "the sheet"}. Apply it from the AI list.`);
        if (previous === "running" && job.status === "failed") toast.error(job.error || "AI could not read that sheet.");
        seenJobs.current.set(job.id, job.status);
      }
    } catch {
      // A restart or a closed page drops the poll. The next tick tries again.
    }
  }, []);

  useEffect(() => {
    loadOst();
  }, []);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const pull = () => void refreshAi(controller.signal);
    const start = window.setTimeout(pull, 0);
    const timer = window.setInterval(pull, 4000);
    return () => {
      controller.abort();
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, [ready, refreshAi]);

  useEffect(() => {
    if (!ready) return;
    persistOst();
    const timer = window.setTimeout(() => {
      setSaveLabel("Saving…");
      void saveOstRemote()
        .then(() => setSaveLabel("Saved"))
        .catch(() => setSaveLabel("Saved on this computer"));
    }, 800);
    return () => window.clearTimeout(timer);
  }, [ready, bids, masters, styleSets, employees, statuses, conditionTypes, defaultLayers, options, activeBidId, revisions]);

  const openBid = (id: string) => {
    setActive(id);
    setViewId(BASE_VIEW);
    setScreen("takeoff");
  };

  const loadDemo = () => {
    const sample = demoBid();
    replaceBid(sample);
    setViewId(BASE_VIEW);
    setScreen("takeoff");
  };

  return (
    <div className="flex h-[calc(100dvh-12.5rem)] min-h-[20rem] w-full max-w-full flex-col overflow-hidden rounded-lg border border-[#d5dde6] bg-white sm:h-[calc(100dvh-10rem)] lg:h-[calc(100dvh-8rem)]">
      <div className="flex flex-wrap items-center gap-1 border-b border-[#d5dde6] bg-[#17324d] px-2 py-1 text-[11px] text-white">
        <Menu label="File">
          <MenuItem onClick={() => { createBid(); setScreen("takeoff"); }}>New bid</MenuItem>
          <MenuItem onClick={() => bid && openBid(duplicateBid(bid.id) ?? bid.id)}>Duplicate bid</MenuItem>
          <MenuItem onClick={() => bid && deleteBid(bid.id)}>Delete bid</MenuItem>
          <MenuItem onClick={() => {
            if (!bid) return;
            useOst.getState().saveRevision(bid.id, `Draft ${new Date().toLocaleString()}`, "draft");
            toast.success("Draft saved");
          }}>Save draft</MenuItem>
          <MenuItem onClick={() => bid && setRevisionsOpen(true)}>Revisions</MenuItem>
          <MenuItem onClick={loadDemo}>Load demo bid</MenuItem>
          <MenuItem onClick={() => importRef.current?.click()}>Import bid JSON</MenuItem>
          <MenuItem onClick={() => bid && downloadText(`${bid.name}.takeoff.json`, JSON.stringify(bid, null, 2), "application/json")}>Export bid file</MenuItem>
          <MenuItem onClick={() => bid && downloadText(`${bid.name}-worksheet.csv`, worksheetCsv(bid, view), "text/csv")}>Export worksheet CSV</MenuItem>
          <MenuItem onClick={() => bid && downloadText(`${bid.name}-takeoff.csv`, takeoffCsv(bid, view), "text/csv")}>Export takeoff CSV</MenuItem>
          <MenuItem onClick={() => bid && downloadText(`${bid.name}-workbook.xls`, workbookHtml(bid, view), "application/vnd.ms-excel")}>Export Excel workbook</MenuItem>
          <MenuItem onClick={() => { setScreen("takeoff"); window.setTimeout(() => studioRef.current?.importPdf(), 50); }}>Import plan PDF</MenuItem>
        </Menu>
        <Menu label="Edit">
          <MenuItem onClick={() => useOst.getState().undo()}>Undo</MenuItem>
          <MenuItem onClick={() => useOst.getState().redo()}>Redo</MenuItem>
          <MenuItem onClick={() => { setScreen("takeoff"); setPendingTool("calibrate"); }}>Set scale</MenuItem>
          <MenuItem onClick={() => studioRef.current?.deleteSelected()}>Delete selected</MenuItem>
        </Menu>
        <Menu label="View">
          <MenuItem onClick={() => studioRef.current?.zoomBy(1.1)}>Zoom in</MenuItem>
          <MenuItem onClick={() => studioRef.current?.zoomBy(1 / 1.1)}>Zoom out</MenuItem>
          <MenuItem onClick={() => studioRef.current?.fit("width")}>Fit width</MenuItem>
          <MenuItem onClick={() => studioRef.current?.fit("page")}>Fit page</MenuItem>
          <MenuItem onClick={() => setScreen("takeoff")}>Takeoff</MenuItem>
          <MenuItem onClick={() => setScreen("worksheet")}>Worksheet</MenuItem>
          <MenuItem onClick={() => setScreen("summary")}>Summary</MenuItem>
        </Menu>
        <Menu label="Bid">
          <MenuItem onClick={() => bid && setCover(true)}>Cover sheet</MenuItem>
          <MenuItem onClick={() => setLibrary(true)}>Condition library</MenuItem>
          <MenuItem onClick={() => setMastersOpen(true)}>Masters and options</MenuItem>
          <MenuItem onClick={() => bid && setScreen("bids")}>All bids</MenuItem>
        </Menu>
        <Menu label="Help">
          <MenuItem onClick={() => setScreen("guide")}>How takeoff works</MenuItem>
        </Menu>
        <span className="ml-auto truncate text-white/70">{bid ? `${bid.name} · ${bid.jobNo || "no job no."}` : "No bid open"}</span>
        <span className="shrink-0 text-white/60">{ready ? saveLabel : "Loading"}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1 border-b border-[#b7c3cf] bg-[#e7edf3] px-1 py-1">
        {([
          ["bids", "Bids", "bids"],
          ["image", "Image", "image"],
          ["takeoff", "Takeoff", "pen"],
          ["worksheet", "Worksheet", "table"],
          ["express", "Project Express", "cloud"],
        ] as const).map(([id, label, icon]) => (
          <motion.button
            key={id}
            type="button"
            onClick={() => setScreen(id)}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            transition={{ duration: 0.12 }}
            className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-semibold ${screen === id ? "bg-white text-[#1e4d7b] shadow-sm" : "text-[#334155] hover:bg-white/70"}`}
          >
            <Icon name={icon === "cloud" ? "spark" : icon} className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{label}</span>
          </motion.button>
        ))}
        <motion.button type="button" whileHover={{ y: -1 }} whileTap={{ scale: 0.97 }} className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-semibold text-[#334155] hover:bg-white/70" onClick={() => bid && setCover(true)} title="Cover sheet">
          <Icon name="folder" className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Cover Sheet</span>
        </motion.button>
        <motion.button type="button" whileHover={{ y: -1 }} whileTap={{ scale: 0.97 }} className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-semibold text-[#334155] hover:bg-white/70" title="Download this bid" onClick={() => bid && downloadText(`${bid.name}.takeoff.json`, JSON.stringify(bid, null, 2), "application/json")}>
          <Icon name="download" className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Send</span>
        </motion.button>
        <span className="ml-auto hidden truncate px-2 text-[11px] font-semibold text-[#17324d] sm:inline">{bid?.name ?? "No bid open"}</span>
        <BidSwitch
          bids={bids}
          activeId={bid?.id ?? ""}
          onOpen={(id) => {
            setActive(id);
            setViewId(BASE_VIEW);
            if (screen === "bids" || screen === "guide") setScreen("takeoff");
          }}
        />
      </div>
      <AiInbox
        jobs={aiJobs}
        onOpen={(job) => {
          setActive(job.bidId);
          setViewId(job.viewId || BASE_VIEW);
          setFocusPage({ id: job.pageId, token: Date.now() });
          setScreen("takeoff");
        }}
        onDismiss={(job) => {
          setAiJobs((current) => current.map((item) => item.id === job.id ? { ...item, status: "dismissed" } : item));
          void apiFetch("/api/ost/ai-jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: job.id, status: "dismissed" }) }).catch(() => undefined);
        }}
        onApply={(job) => {
          if (!job.result) return;
          const target = useOst.getState().bids.find((item) => item.id === job.bidId);
          if (!target) {
            toast.error("That bid is no longer here.");
            return;
          }
          const locked = useOst.getState().statuses.find((status) => status.id === target.statusId)?.locked === true;
          if (locked) {
            toast.error("That job is locked. Change its status before applying AI.");
            return;
          }
          let added = 0;
          useOst.getState().updateBid(job.bidId, (next) => {
            added = applyAiToBid(next, { pageId: job.pageId, viewId: job.viewId, areaId: job.areaId, read: job.result! });
          });
          if (!added) toast.message("Nothing from that read matched a condition on the sheet.");
          else toast.success(`${added} AI marks are on the AI layer. Hide that layer to see your own takeoff.`);
          setActive(job.bidId);
          setViewId(job.viewId || BASE_VIEW);
          setFocusPage({ id: job.pageId, token: Date.now() });
          setScreen("takeoff");
          setAiJobs((current) => current.map((item) => item.id === job.id ? { ...item, status: "applied" } : item));
          void apiFetch("/api/ost/ai-jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: job.id, status: "applied" }) }).catch(() => undefined);
        }}
      />
      <AnimatePresence mode="wait">
      <motion.div
        key={screen}
        className={`flex min-h-0 flex-1 flex-col ${screen === "takeoff" || screen === "image" ? "overflow-hidden" : "overflow-auto"}`}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
      >
        <Suspense fallback={<ScreenFallback />}>
        {!ready ? <ScreenFallback label="Loading bids" /> : null}
        {ready && screen === "bids" ? (
          <BidsHome
            query={query}
            onQuery={setQuery}
            onOpen={openBid}
            onCreate={(system) => {
              const id = createBid(system === "metric" ? "Metric bid" : "New bid", system);
              setActive(id);
              setScreen("takeoff");
            }}
            onDemo={loadDemo}
          />
        ) : null}
        {ready && screen === "guide" ? <div className="p-4"><GuideBook /></div> : null}
        {ready && bid && (screen === "takeoff" || screen === "image") ? (
          <div className="min-h-0 flex-1">
          <TakeoffStudio
            ref={studioRef}
            bid={bid}
            viewId={view}
            pane={screen === "image" ? "image" : "takeoff"}
            onView={setViewId}
            onEditCondition={(id) => setConditionId(id)}
            onCover={() => setCover(true)}
            pendingTool={pendingTool}
            onPendingCleared={() => setPendingTool(null)}
            onAiQueued={() => void refreshAi()}
            focusPage={focusPage}
            aiRunning={aiJobs.some((job) => job.status === "running")}
          />
          </div>
        ) : null}
        {ready && !bid && screen !== "bids" && screen !== "guide" && screen !== "express" ? (
          <div className="p-6 text-sm">
            <p>Create a bid on the Projects tab, then open it.</p>
            <button type="button" className="btn-primary mt-3 text-xs" onClick={() => setScreen("bids")}>Go to projects</button>
          </div>
        ) : null}
        {ready && bid && screen === "worksheet" ? <div className="p-4"><EstimateSheet bid={bid} viewId={view} /></div> : null}
        {ready && screen === "express" ? (
          <div className="max-w-xl space-y-3 p-4 text-sm text-[#17324d]">
            <h2 className="text-base font-semibold">Project Express</h2>
            <p>In On-Screen Takeoff, Project Express uploads the bid so another estimator can open it. A second person who opens that shared bid is read-only until the first person closes it.</p>
            <p>This tool keeps the bid in Postgres for the signed-in account, and Send downloads the bid file so you can hand it to someone else. They import it from File, Import bid JSON.</p>
            {bid ? (
              <button type="button" className="btn-primary text-xs" onClick={() => downloadText(`${bid.name}.takeoff.json`, JSON.stringify(bid, null, 2), "application/json")}>Download this bid</button>
            ) : (
              <p>Open a bid first.</p>
            )}
          </div>
        ) : null}
        {ready && bid && screen === "summary" ? <div className="p-3 sm:p-4"><SummarySheet bid={bid} viewId={view} /></div> : null}
        </Suspense>
      </motion.div>
      </AnimatePresence>
      <input
        ref={importRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          try {
            const parsed = JSON.parse(await file.text()) as { id?: string; name?: string; pages?: unknown[] };
            if (!parsed || !Array.isArray(parsed.pages)) throw new Error("That file is not a takeoff bid");
            replaceBid(parsed as Bid);
            setScreen("takeoff");
          } catch (error) {
            window.alert(error instanceof Error ? error.message : "Could not import that file");
          }
        }}
      />
      <Suspense fallback={null}>
      <AnimatePresence>
      {cover && bid ? <CoverSheetDialog key="cover" bid={bid} onClose={() => setCover(false)} /> : null}
      {revisionsOpen && bid ? <RevisionDialog key="revisions" bid={bid} onClose={() => setRevisionsOpen(false)} /> : null}
      {mastersOpen ? <MastersDialog key="masters" onClose={() => setMastersOpen(false)} /> : null}
      {conditionId !== undefined && bid ? (
        <ConditionDialog key="condition" bid={bid} conditionId={conditionId} onClose={() => setConditionId(undefined)} />
      ) : null}
      {library && bid ? (
        <LibraryDialog
          key="library"
          onClose={() => setLibrary(false)}
          onInsert={(conditions) => insertConditions(bid.id, conditions.map((item) => cloneCondition(item)))}
          onSaveSet={() => saveStyleSet(`${bid.name} styles`, bid.conditions)}
          onDeleteMaster={deleteMaster}
          onDeleteSet={deleteStyleSet}
        />
      ) : null}
      </AnimatePresence>
      </Suspense>
    </div>
  );
}

function RevisionDialog({ bid, onClose }: { bid: Bid; onClose: () => void }) {
  const revisions = useOst((state) => state.revisions).filter((item) => item.bidId === bid.id);
  const [name, setName] = useState("Revision");
  return (
    <Modal
      title="Revisions"
      subtitle="The open bid saves on its own. A draft or revision is a copy you can restore later. Restoring replaces this bid, and Undo brings the current copy back."
      onClose={onClose}
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <input className="field-control" value={name} onChange={(event) => setName(event.target.value)} aria-label="Revision name" />
        <button
          type="button"
          className="btn-primary shrink-0 text-xs"
          onClick={() => {
            useOst.getState().saveRevision(bid.id, name, "revision");
            toast.success("Revision saved");
          }}
        >
          Save revision
        </button>
        <button
          type="button"
          className="btn-secondary shrink-0 text-xs"
          onClick={() => {
            useOst.getState().saveRevision(bid.id, `Draft ${new Date().toLocaleString()}`, "draft");
            toast.success("Draft saved");
          }}
        >
          Save draft
        </button>
      </div>
      <div className="mt-3 overflow-x-auto rounded-lg border border-[#e1e7ee]">
        <table className="w-full min-w-[28rem] text-left text-xs">
          <thead className="bg-[#f4f7fa] text-[#5c6f82]">
            <tr>
              {["Kind", "Name", "Saved", ""].map((label) => (
                <th key={label} className="px-3 py-2 font-semibold">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {revisions.map((item) => (
              <tr key={item.id} className="border-t border-[#eef2f6]">
                <td className="px-3 py-2 capitalize">{item.kind}</td>
                <td className="px-3 py-2 font-semibold text-[#17324d]">{item.label}</td>
                <td className="px-3 py-2 text-[#5c6f82]">{item.at.slice(0, 16).replace("T", " ")}</td>
                <td className="px-3 py-2 text-right">
                  <button
                    type="button"
                    className="mr-2 font-semibold text-[#1e4d7b]"
                    onClick={() => {
                      const restored = useOst.getState().restoreRevision(item.id);
                      if (!restored) {
                        toast.error("This bid is locked. Change its status before restoring.");
                        return;
                      }
                      toast.success("Revision restored");
                      onClose();
                    }}
                  >
                    Restore
                  </button>
                  <button type="button" className="text-[#9f1239]" onClick={() => useOst.getState().deleteRevision(item.id)}>Delete</button>
                </td>
              </tr>
            ))}
            {revisions.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-6 text-[#5c6f82]">No drafts or revisions yet.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function BidSwitch({ bids, activeId, onOpen }: { bids: Bid[]; activeId: string; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <motion.button
        type="button"
        title="Open a bid"
        aria-label="Open a bid"
        aria-expanded={open}
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.96 }}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-7 items-center gap-1 rounded bg-white px-1.5 text-[#1e4d7b] shadow-sm"
      >
        <Icon name="bids" className="h-3.5 w-3.5" />
        {bids.length > 1 ? <span className="text-[10px] font-bold">{bids.length}</span> : null}
        <Icon name="chevronRight" className={`h-3 w-3 transition-transform ${open ? "rotate-90" : ""}`} />
      </motion.button>
      {open ? <button type="button" className="fixed inset-0 z-20 cursor-default" aria-label="Close bids" onClick={() => setOpen(false)} /> : null}
      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.14 }}
            className="absolute right-0 z-30 mt-1 w-64 max-w-[80vw] overflow-hidden rounded-lg border border-[#d5dde6] bg-white text-[#17324d] shadow-lg"
          >
            <p className="border-b border-[#eef2f6] px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-[#5c6f82]">Open a bid</p>
            {bids.length === 0 ? <p className="px-3 py-3 text-xs text-[#5c6f82]">No bids yet.</p> : null}
            <div className="max-h-64 overflow-auto py-1">
              {bids.map((item) => (
                <motion.button
                  key={item.id}
                  type="button"
                  whileHover={{ x: 3 }}
                  onClick={() => {
                    onOpen(item.id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-[#eef5fb] ${item.id === activeId ? "bg-[#f4f8fc] font-semibold text-[#1e4d7b]" : ""}`}
                >
                  <Icon name={item.id === activeId ? "check" : "folder"} className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.name}</span>
                    <span className="block truncate text-[10px] font-normal text-[#5c6f82]">{item.jobNo || "No job number"}</span>
                  </span>
                </motion.button>
              ))}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function Menu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" className="rounded px-2 py-1 hover:bg-white/10" onClick={() => setOpen((value) => !value)}>{label}</button>
      {open ? <button type="button" className="fixed inset-0 z-20 cursor-default" aria-label="Close menu" onClick={() => setOpen(false)} /> : null}
      <MenuPanel open={open}>
        <div onClick={() => setOpen(false)}>{children}</div>
      </MenuPanel>
    </div>
  );
}

function MenuItem({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <motion.button type="button" whileHover={{ x: 3 }} className="block w-full px-3 py-1.5 text-left text-xs hover:bg-[#eef5fb]" onClick={onClick}>
      {children}
    </motion.button>
  );
}

function BidsHome({
  query,
  onQuery,
  onOpen,
  onCreate,
  onDemo,
}: {
  query: string;
  onQuery: (value: string) => void;
  onOpen: (id: string) => void;
  onCreate: (system: "imperial" | "metric") => void;
  onDemo: () => void;
}) {
  const bids = useOst((state) => state.bids);
  const statuses = useOst((state) => state.statuses);
  const deleteBid = useOst((state) => state.deleteBid);
  const updateBid = useOst((state) => state.updateBid);
  const [statusId, setStatusId] = useState("");
  const shown = bids.filter((bid) => {
    const text = `${bid.name} ${bid.jobNo} ${bid.client} ${bid.estimator}`.toLowerCase();
    if (query && !text.includes(query.toLowerCase())) return false;
    if (statusId && bid.statusId !== statusId) return false;
    return true;
  });
  const [filterKey, setFilterKey] = useState(`${query}|${statusId}`);
  const pager = usePage(shown, 8);
  if (filterKey !== `${query}|${statusId}`) {
    setFilterKey(`${query}|${statusId}`);
    pager.setPage(1);
  }
  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[#17324d]">Projects</h2>
          <p className="text-xs text-[#5c6f82]">Each bid holds the plan, conditions, takeoff, alternates, and the estimate worksheet.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary text-xs" onClick={() => onCreate("imperial")}>New imperial bid</button>
          <button type="button" className="btn-secondary text-xs" onClick={() => onCreate("metric")}>New metric bid</button>
          <button type="button" className="btn-secondary text-xs" onClick={onDemo}>Load demo bid</button>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
      <input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search bids" className="field-control sm:max-w-sm" />
      <select value={statusId} onChange={(event) => setStatusId(event.target.value)} className="field-control sm:max-w-xs">
        <option value="">All statuses</option>
        {statuses.map((status) => (
          <option key={status.id} value={status.id}>{status.name}{status.locked ? " (locked)" : ""}</option>
        ))}
      </select>
      </div>
      <div className="overflow-x-auto rounded-lg border border-[#e1e7ee]">
        <table className="w-full min-w-[40rem] text-left text-xs">
          <thead className="bg-[#f4f7fa] text-[#5c6f82]">
            <tr>
              {["Bid", "Job no.", "Client", "Status", "Due", "Updated", ""].map((label) => (
                <th key={label} className="px-3 py-2 font-semibold">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pager.slice.map((bid) => (
              <motion.tr
                key={bid.id}
                whileHover={{ backgroundColor: "#f4f8fc" }}
                transition={{ duration: 0.12 }}
                className="border-t border-[#eef2f6]"
              >
                <td className="px-3 py-2">
                  <button type="button" className="font-semibold text-[#1e4d7b]" onClick={() => onOpen(bid.id)}>{bid.name}</button>
                  {bid.children.map((child) => (
                    <p key={child.id} className="pl-3 text-[#5c6f82]">{child.kind === "alternate" ? "Alt" : "CO"} · {child.name}{child.accepted ? " · accepted" : ""}</p>
                  ))}
                </td>
                <td className="px-3 py-2">{bid.jobNo}</td>
                <td className="px-3 py-2">{bid.client}</td>
                <td className="px-3 py-2">
                  <select
                    className="h-7 rounded border border-[#c5d0db] bg-white px-1"
                    value={bid.statusId}
                    onChange={(event) => updateBid(bid.id, (next) => { next.statusId = event.target.value; })}
                  >
                    <option value="">No status</option>
                    {statuses.map((status) => (
                      <option key={status.id} value={status.id}>{status.name}</option>
                    ))}
                  </select>
                </td>
                <td className="px-3 py-2">{bid.dueDate}</td>
                <td className="px-3 py-2">{bid.updatedAt.slice(0, 10)}</td>
                <td className="px-3 py-2 text-right">
                  <span className="inline-flex items-center justify-end gap-1">
                    <motion.button
                      type="button"
                      title="Open bid"
                      aria-label={`Open ${bid.name}`}
                      whileHover={{ x: 2, scale: 1.08 }}
                      whileTap={{ scale: 0.94 }}
                      onClick={() => onOpen(bid.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[#e7eef6] text-[#1e4d7b]"
                    >
                      <Icon name="open" />
                    </motion.button>
                    <motion.button
                      type="button"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9f1239]"
                      aria-label="Delete bid"
                      title="Delete bid"
                      whileHover={{ scale: 1.08 }}
                      whileTap={{ scale: 0.94 }}
                      onClick={() => deleteBid(bid.id)}
                    >
                      <Icon name="trash" />
                    </motion.button>
                  </span>
                </td>
              </motion.tr>
            ))}
            {pager.total === 0 ? (
              <tr><td colSpan={7} className="px-3 py-6 text-[#5c6f82]">No bids yet. Create one, or load the Riverside Clinic demo.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <Pager page={pager.page} pages={pager.pages} from={pager.from} to={pager.to} total={pager.total} onPage={pager.setPage} />
    </div>
  );
}

function LibraryDialog({
  onClose,
  onInsert,
  onSaveSet,
  onDeleteMaster,
  onDeleteSet,
}: {
  onClose: () => void;
  onInsert: (conditions: Parameters<typeof insertConditions>[1]) => void;
  onSaveSet: () => void;
  onDeleteMaster: (id: string) => void;
  onDeleteSet: (id: string) => void;
}) {
  const fullMasters = useOst((state) => state.masters);
  const fullSets = useOst((state) => state.styleSets);
  const styles = usePage(fullMasters, 8);
  const sets = usePage(fullSets, 6);
  return (
    <Modal
      title="Condition library"
      subtitle="Insert a saved condition, or a whole style set, into this bid."
      onClose={onClose}
      wide
      footer={<button type="button" className="btn-secondary text-xs" onClick={onSaveSet}>Save this bid as a style set</button>}
    >
      <div className="overflow-x-auto rounded-lg border border-[#e1e7ee]">
        <table className="w-full min-w-[28rem] text-left text-sm">
          <thead className="bg-[#f4f7fa] text-[11px] uppercase tracking-wide text-[#5c6f82]">
            <tr>
              <th className="px-3 py-2">Condition</th>
              <th className="px-3 py-2">Style</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {styles.slice.map((condition) => (
              <tr key={condition.id} className="border-t border-[#eef2f6]">
                <td className="px-3 py-2">{condition.name}</td>
                <td className="px-3 py-2 capitalize">{condition.style}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className="btn-secondary mr-2 px-2 py-1 text-xs" onClick={() => onInsert([condition])}>Insert</button>
                  <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9f1239] hover:bg-[#fff1f2]" aria-label="Delete" title="Delete" onClick={() => onDeleteMaster(condition.id)}><Icon name="trash" /></button>
                </td>
              </tr>
            ))}
            {styles.total === 0 ? <tr><td colSpan={3} className="px-3 py-4 text-xs text-[#5c6f82]">No saved conditions yet. Open a condition and choose Save to library.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <Pager page={styles.page} pages={styles.pages} from={styles.from} to={styles.to} total={styles.total} onPage={styles.setPage} />
      <div className="mt-4 overflow-x-auto rounded-lg border border-[#e1e7ee]">
        <table className="w-full min-w-[28rem] text-left text-sm">
          <thead className="bg-[#f4f7fa] text-[11px] uppercase tracking-wide text-[#5c6f82]">
            <tr>
              <th className="px-3 py-2">Style set</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {sets.slice.map((set) => (
              <tr key={set.id} className="border-t border-[#eef2f6]">
                <td className="px-3 py-2">
                  <p className="font-semibold">{set.name}</p>
                  <p className="text-xs text-[#5c6f82]">{set.conditions.map((item) => item.name).join(", ")}</p>
                </td>
                <td className="px-3 py-2 text-right align-top">
                  <button type="button" className="btn-secondary mr-2 px-2 py-1 text-xs" onClick={() => onInsert(set.conditions)}>Insert all</button>
                  <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9f1239] hover:bg-[#fff1f2]" aria-label="Delete set" title="Delete set" onClick={() => onDeleteSet(set.id)}><Icon name="trash" /></button>
                </td>
              </tr>
            ))}
            {sets.total === 0 ? <tr><td colSpan={2} className="px-3 py-4 text-xs text-[#5c6f82]">No style sets yet.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <Pager page={sets.page} pages={sets.pages} from={sets.from} to={sets.to} total={sets.total} onPage={sets.setPage} />
    </Modal>
  );
}
