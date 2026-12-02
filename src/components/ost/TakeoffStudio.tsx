"use client";

import { Modal } from "@/components/ost/bits";
import { PlanStage, type Selection, type StudioTool } from "@/components/ost/PlanStage";
import { areasInOrder, csvEscape, estimateRows, formatQty, money, objectCentroid, quantityMap, rotatePoints, simplifyPath } from "@/ost/measure";
import { apiFetch } from "@/lib/client/api-fetch";
import { readSheetLabel } from "@/ost/auto-name";
import { recallPdf, rememberPdf } from "@/ost/pdf-cache";
import { blankPage, defaultScale, newId, PAGE_SIZES, scaleChoices, viewLabel } from "@/ost/project";
import { addChild, downloadText, useOst } from "@/ost/store";
import type { Bid, Condition, PlanPage, TakeoffObject } from "@/ost/types";
import { BASE_VIEW, unitLabel } from "@/ost/types";
import { downloadTakeoffEstimatePdf } from "@/lib/pdf/download-takeoff-estimate-pdf";
import { PRICE_GROUPS } from "@/ost/price-groups";
import { Icon, IconButton, type IconName } from "@/components/ost/icons";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { Fragment, forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore } from "react";

export type StudioHandle = {
  setTool: (tool: StudioTool) => void;
  fit: (mode: "width" | "page") => void;
  zoomBy: (factor: number) => void;
  importPdf: () => void;
  exportCsv: () => void;
  deleteSelected: () => void;
};

const TOOLS: { id: StudioTool; label: string; title: string; icon: IconName }[] = [
  { id: "select", label: "Select", title: "Select, move, and drag vertices", icon: "mouse" },
  { id: "pan", label: "Pan", title: "Drag the sheet. Hold Space for a temporary pan.", icon: "hand" },
  { id: "takeoff", label: "Takeoff", title: "Trace the selected condition. Check more conditions to draw them all with one trace.", icon: "pen" },
  { id: "autocount", label: "Count", title: "Box one symbol. Matching symbols on this sheet are counted.", icon: "scan" },
  { id: "calibrate", label: "Scale", title: "Click two points on a known dimension, then type that distance.", icon: "ruler" },
  { id: "split", label: "Split", title: "Click a linear object, or click two points across an area.", icon: "split" },
  { id: "dimension", label: "Dim", title: "Reference dimension. It is not added to quantities.", icon: "ruler" },
  { id: "text", label: "Text", title: "Place a text note", icon: "type" },
  { id: "highlight", label: "Highlight", title: "Drag a highlight", icon: "highlight" },
  { id: "callout", label: "Callout", title: "Click the arrow tip, then the label point", icon: "message" },
  { id: "arrow", label: "Arrow", title: "Two-click arrow", icon: "arrow" },
  { id: "line", label: "Line", title: "Two-click line", icon: "line" },
  { id: "rect", label: "Box", title: "Drag a rectangle", icon: "square" },
  { id: "oval", label: "Oval", title: "Drag an oval", icon: "circle" },
  { id: "cloud", label: "Cloud", title: "Drag a revision cloud", icon: "cloud" },
  { id: "polygon", label: "Polygon", title: "Click corners, then finish", icon: "hexagon" },
  { id: "ink", label: "Ink", title: "Freehand ink", icon: "pen" },
  { id: "hotlink", label: "Link", title: "Drag a hotlink to another sheet", icon: "link" },
  { id: "namedView", label: "View", title: "Drag a named view", icon: "frame" },
  { id: "zone", label: "Zone", title: "Draw a zone. Negative zones subtract takeoff inside them.", icon: "map" },
  { id: "marker", label: "Marker", title: "Repeat the selected typical group at this point", icon: "pin" },
  { id: "group", label: "Group", title: "Drag the frame for a typical group", icon: "group" },
  { id: "comment", label: "Note", title: "Drop a comment", icon: "note" },
];

export const TakeoffStudio = forwardRef<StudioHandle, {
  bid: Bid;
  viewId: string;
  onView: (viewId: string) => void;
  onEditCondition: (conditionId: string | null) => void;
  onCover: () => void;
  pendingTool: StudioTool | null;
  onPendingCleared: () => void;
  pane?: "image" | "takeoff";
  onAiQueued?: () => void;
  focusPage?: { id: string; token: number } | null;
  aiRunning?: boolean;
}>(function TakeoffStudio({ bid, viewId, onView, onEditCondition, onCover, pendingTool, onPendingCleared, pane = "takeoff", onAiQueued, focusPage = null, aiRunning = false }, ref) {
  const updateBid = useOst((state) => state.updateBid);
  const undo = useOst((state) => state.undo);
  const redo = useOst((state) => state.redo);
  const options = useOst((state) => state.options);
  const statuses = useOst((state) => state.statuses);
  const locked = statuses.find((status) => status.id === bid.statusId)?.locked === true;
  const [picked, setPicked] = useState<string[]>([]);
  const clipRef = useRef<TakeoffObject[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [pageId, setStoredPage] = useState(bid.pages[0]?.id ?? "");
  const [focusToken, setFocusToken] = useState(0);
  const pendingFocus = focusPage && focusPage.token !== focusToken && bid.pages.some((item) => item.id === focusPage.id) ? focusPage.id : "";
  const shownPageId = pendingFocus || pageId;
  const choosePage = useCallback((id: string) => {
    setFocusToken((current) => (focusPage && focusPage.token !== current ? focusPage.token : current));
    setStoredPage(id);
  }, [focusPage]);
  const [zoom, setZoom] = useState(0.4);
  const zoomRef = useRef(zoom);
  const paintedZoomRef = useRef(zoom);
  const pendingScrollRef = useRef<{ left: number; top: number; target: number } | null>(null);
  const [tool, setTool] = useState<StudioTool>("takeoff");
  const [conditionId, setConditionId] = useState(bid.conditions[0]?.id ?? "");
  const [alsoIds, setAlsoIds] = useState<string[]>([]);
  const [areaId, setAreaId] = useState("");
  const [continuous, setContinuous] = useState(false);
  const [backout, setBackout] = useState(false);
  const [alignGrid, setAlignGrid] = useState(false);
  const [legend, setLegend] = useState(true);
  const [conditionsOpen, setConditionsOpen] = useState(true);
  const [layersOpen, setLayersOpen] = useState(true);
  const dockWide = useSyncExternalStore(subscribeDockWide, dockWideSnapshot, () => false);
  const [dockMoved, setDockMoved] = useState(false);
  const toggleConditions = () => { setDockMoved(true); setConditionsOpen((open) => !open); };
  const toggleLayers = () => { setDockMoved(true); setLayersOpen((open) => !open); };
  const [dockTab, setDockTab] = useState<"bid" | "conditions" | "zones">(pane === "image" ? "bid" : "conditions");
  const [readout, setReadout] = useState("");
  const [author, setAuthor] = useState(bid.estimator || "Estimator");
  const [zoneId, setZoneId] = useState("");
  const [groupId, setGroupId] = useState(bid.typicalGroups[0]?.id ?? "");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [status, setStatus] = useState("Select a condition and trace the plan.");
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [sendingSheet, setSendingSheet] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [estimateOpen, setEstimateOpen] = useState(false);
  const [estimatePrompt, setEstimatePrompt] = useState("");
  const [estimateGroup, setEstimateGroup] = useState("1");
  const [estimateCopies, setEstimateCopies] = useState(1);
  const [estimating, setEstimating] = useState(false);
  const [estimateJob, setEstimateJob] = useState<EstimateJobView | null>(null);
  const [estimateSeen, setEstimateSeen] = useState(false);
  const [estimateHistory, setEstimateHistory] = useState<EstimateJobView[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [openedEstimateId, setOpenedEstimateId] = useState<string | null>(null);
  const [historyBidId, setHistoryBidId] = useState(bid.id);
  const historyRequest = useRef(0);
  if (historyBidId !== bid.id) {
    setHistoryBidId(bid.id);
    setHistoryOpen(false);
    setOpenedEstimateId(null);
    setEstimateSeen(true);
    setEstimateHistory([]);
    setHistoryLoaded(false);
    setHistoryError(false);
    setEstimateJob((current) => current?.bidId === bid.id ? current : null);
  }
  const [aiIds, setAiIds] = useState<string[]>([]);
  const [filterArea, setFilterArea] = useState(false);
  const page = bid.pages.find((item) => item.id === shownPageId) ?? bid.pages[0];
  const activeConditionId = bid.conditions.some((item) => item.id === conditionId) ? conditionId : (bid.conditions[0]?.id ?? "");
  const activeTool = pendingTool ?? tool;
  const pageIndex = page ? bid.pages.findIndex((item) => item.id === page.id) : -1;
  const [seenPane, setSeenPane] = useState(pane);
  if (seenPane !== pane) {
    setSeenPane(pane);
    setDockTab(pane === "image" ? "bid" : "conditions");
  }

  const chooseTool = useCallback((next: StudioTool) => {
    setTool(next);
    if (pendingTool) onPendingCleared();
  }, [onPendingCleared, pendingTool]);

  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const scroller = scrollerRef.current;
    const stage = scroller?.querySelector("[data-plan-stage]") as HTMLElement | null;
    const painted = paintedZoomRef.current || zoomRef.current || 1;
    const target = clamp(zoomRef.current * factor);
    if (Math.abs(target - zoomRef.current) < 1e-6) return;
    if (scroller && stage && stage.getBoundingClientRect().width > 0) {
      const scrollerRect = scroller.getBoundingClientRect();
      const stageRect = stage.getBoundingClientRect();
      const scale = target / painted;
      const px = clientX - scrollerRect.left;
      const py = clientY - scrollerRect.top;
      pendingScrollRef.current = {
        left: stageRect.left - scrollerRect.left + scroller.scrollLeft + (clientX - stageRect.left) * scale - px,
        top: stageRect.top - scrollerRect.top + scroller.scrollTop + (clientY - stageRect.top) * scale - py,
        target,
      };
    }
    zoomRef.current = target;
    setZoom(target);
  }, []);

  const zoomCenter = useCallback((factor: number) => {
    const rect = scrollerRef.current?.getBoundingClientRect();
    if (!rect) {
      zoomRef.current = clamp(zoomRef.current * factor);
      setZoom(zoomRef.current);
      return;
    }
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  }, [zoomAt]);

  useEffect(() => {
    let cancel = false;
    recallPdf(bid.id).then((bytes) => {
      if (!cancel) setPdfBytes(bytes);
    });
    return () => {
      cancel = true;
    };
  }, [bid.id, bid.planFileName]);

  const fit = useCallback((mode: "width" | "page") => {
    const scroller = scrollerRef.current;
    const current = bid.pages.find((item) => item.id === pageId) ?? bid.pages[0];
    if (!scroller || !current || scroller.clientWidth < 40) return;
    const zx = (scroller.clientWidth - 48) / current.width;
    const zy = (scroller.clientHeight - 48) / current.height;
    setZoom(clamp(mode === "width" ? zx : Math.min(zx, zy)));
  }, [bid.pages, pageId]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => fit("width"));
    return () => cancelAnimationFrame(frame);
  }, [page?.id, fit]);

  const onStatus = useCallback((text: string) => setStatus(text), []);

  const importPdf = useCallback(async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdfjs = (await import("pdfjs-dist")) as unknown as {
      GlobalWorkerOptions: { workerSrc: string };
      getDocument: (src: { data: Uint8Array }) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getViewport: (p: { scale: number }) => { width: number; height: number } }>; destroy: () => void }> };
    };
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const payload = new Uint8Array(bytes.byteLength);
    payload.set(bytes);
    const doc = await pdfjs.getDocument({ data: payload }).promise;
    const imported: PlanPage[] = [];
    for (let index = 1; index <= doc.numPages; index++) {
      const pdfPage = await doc.getPage(index);
      const viewport = pdfPage.getViewport({ scale: 1 });
      imported.push({
        id: newId(),
        name: `Page ${index}`,
        sheet: String(index),
        width: viewport.width,
        height: viewport.height,
        pdfPageIndex: index,
        scale: defaultScale(bid.unitSystem),
        areaId: "",
        folder: "",
        repeats: 1,
        repeatAreaIds: [],
        overlayPageId: "",
        pageSize: "",
      });
    }
    doc.destroy();
    rememberPdf(bid.id, bytes);
    updateBid(bid.id, (next) => {
      const keep = next.objects.length > 0 || next.annotations.length > 0;
      next.pages = keep ? next.pages.concat(imported) : imported;
      next.planFileName = file.name;
    });
    setPdfBytes(bytes);
    choosePage(imported[0]?.id ?? pageId);
    toast.success(bid.objects.length ? "Sheets added. Earlier takeoff stays on its own sheets." : `Opened ${file.name}`);
  }, [bid.id, bid.objects.length, bid.unitSystem, choosePage, pageId, updateBid]);

  const nameSheets = useCallback(async () => {
    if (!pdfBytes) {
      toast.error("Import a PDF first");
      return;
    }
    const pdfjs = (await import("pdfjs-dist")) as unknown as {
      GlobalWorkerOptions: { workerSrc: string };
      getDocument: (src: { data: Uint8Array }) => { promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{
          getViewport: (p: { scale: number }) => { width: number; height: number };
          getTextContent: () => Promise<{ items: { str?: string; transform?: number[] }[] }>;
        }>;
        destroy: () => void;
      }> };
    };
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const payload = new Uint8Array(pdfBytes.byteLength);
    payload.set(pdfBytes);
    const doc = await pdfjs.getDocument({ data: payload }).promise;
    const named: { id: string; sheet: string; name: string }[] = [];
    for (const sheet of bid.pages) {
      if (sheet.pdfPageIndex == null) continue;
      const pdfPage = await doc.getPage(sheet.pdfPageIndex);
      const viewport = pdfPage.getViewport({ scale: 1 });
      const content = await pdfPage.getTextContent();
      const runs = content.items.flatMap((item) => {
        if (!item.str || !item.transform) return [];
        return [{ text: item.str, x: item.transform[4] ?? 0, y: viewport.height - (item.transform[5] ?? 0) }];
      });
      const label = readSheetLabel(runs, viewport.width, viewport.height);
      if (label) named.push({ id: sheet.id, sheet: label.sheet, name: label.name });
    }
    doc.destroy();
    if (!named.length) {
      toast.error("No sheet number was found in a title block");
      return;
    }
    updateBid(bid.id, (next) => {
      for (const label of named) {
        const target = next.pages.find((item) => item.id === label.id);
        if (!target) continue;
        target.sheet = label.sheet;
        if (label.name) target.name = label.name;
      }
    });
    toast.success(`Named ${named.length} sheets from the title block`);
  }, [bid.id, bid.pages, pdfBytes, updateBid]);

  const aiBusy = sendingSheet || aiRunning;

  const openAi = () => {
    if (aiBusy) return;
    if (locked) {
      toast.error("This job is locked. Change the status on Projects to edit it.");
      return;
    }
    if (!pdfBytes || !page || page.pdfPageIndex == null) {
      toast.error("Import a plan PDF, then open the sheet you want read.");
      return;
    }
    setAiIds(activeConditionId ? [activeConditionId] : []);
    setAiOpen(true);
  };

  const readSheet = useCallback(async (chosen: string[]) => {
    if (sendingSheet) return;
    const requests = bid.conditions.filter((item) => chosen.includes(item.id)).slice(0, 12).map((item) => ({ id: item.id, name: item.name, style: item.style }));
    if (!requests.length || !pdfBytes || !page || page.pdfPageIndex == null) return;
    const names = requests.map((item) => item.name).join(", ");
    setSendingSheet(true);
    setStatus(`Sending ${names} for ${page.sheet}. You can keep working.`);
    try {
      const jpeg = await renderSheetJpeg(pdfBytes, page.pdfPageIndex);
      const response = await apiFetch("/api/ost/read-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: jpeg,
          unitSystem: bid.unitSystem,
          conditions: requests,
          bidId: bid.id,
          bidName: bid.name,
          pageId: page.id,
          pageLabel: [page.sheet, page.name].filter(Boolean).join(" · "),
          viewId,
          areaId,
        }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error || "The sheet could not be sent");
      setAiOpen(false);
      toast.success(`${names} is being read. It stays in the AI list if you switch bids or refresh.`);
      setStatus(`${names} is in the AI list. Apply it when it is ready.`);
      onAiQueued?.();
    } catch (error) {
      const message = error instanceof Error ? error.message : "The sheet could not be sent";
      toast.error(message);
      setStatus(message);
    } finally {
      setSendingSheet(false);
    }
  }, [areaId, bid.conditions, bid.id, bid.name, bid.unitSystem, onAiQueued, page, pdfBytes, sendingSheet, viewId]);

  const runEstimate = useCallback(async () => {
    if (estimating) return;
    if (!pdfBytes || !page || page.pdfPageIndex == null) {
      toast.error("Import a plan PDF, then open the sheet you want priced.");
      return;
    }
    const label = [page.sheet, page.name].filter(Boolean).join(" · ");
    const family = /vanity/i.test(label) ? "vanity" : "kitchen";
    setEstimating(true);
    setStatus(`Reading ${label || "this page"} in magnified parts so the dimensions can be read.`);
    try {
      const images = await renderEstimateTiles(pdfBytes, page.pdfPageIndex);
      const response = await apiFetch("/api/ost/run-estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          images,
          bidId: bid.id,
          pageId: page.id,
          pageLabel: label,
          prompt: estimatePrompt,
          group: estimateGroup,
          copies: estimateCopies,
          family,
        }),
      });
      const payload = await response.json().catch(() => null) as { error?: string; job?: EstimateJobView } | null;
      const started = payload?.job;
      if (!response.ok || !started) throw new Error(payload?.error || "The estimate could not be started");
      setEstimateJob(started);
      setEstimateHistory((current) => [started, ...current.filter((job) => job.id !== started.id)]);
      setEstimateSeen(false);
      setEstimateOpen(false);
      setHistoryOpen(false);
      setOpenedEstimateId(null);
      toast.success(`Measuring ${label || "this page"} only.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The estimate could not be started";
      toast.error(message);
      setStatus(message);
    } finally {
      setEstimating(false);
    }
  }, [bid.id, estimateCopies, estimateGroup, estimatePrompt, estimating, page, pdfBytes]);

  const loadEstimateHistory = useCallback(async (signal?: AbortSignal) => {
    const request = ++historyRequest.current;
    try {
      const response = await apiFetch(`/api/ost/estimate-jobs?bidId=${encodeURIComponent(bid.id)}`, { signal, cache: "no-store" });
      if (signal?.aborted || request !== historyRequest.current) return null;
      if (!response.ok) {
        setHistoryError(true);
        return null;
      }
      const payload = await response.json().catch(() => null) as { jobs?: EstimateJobView[] } | null;
      if (signal?.aborted || request !== historyRequest.current) return null;
      const jobs = Array.isArray(payload?.jobs) ? payload.jobs : [];
      setHistoryError(false);
      setHistoryLoaded(true);
      setEstimateHistory(jobs);
      return jobs;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null;
      if (request !== historyRequest.current) return null;
      setHistoryError(true);
      return null;
    }
  }, [bid.id]);

  const estimateJobId = estimateJob?.id ?? "";
  const estimateJobStatus = estimateJob?.status ?? "";
  useEffect(() => {
    if (!estimateJobId || estimateJobStatus !== "running") return;
    const jobId = estimateJobId;
    const controller = new AbortController();
    const pull = async () => {
      const jobs = await loadEstimateHistory(controller.signal);
      if (!jobs || controller.signal.aborted) return;
      const next = jobs.find((job) => job.id === jobId);
      if (!next) return;
      setEstimateJob(next);
      if (next.status === "ready") {
        setEstimateSeen(false);
        setStatus(`Estimate ready for ${next.pageLabel || "this page"}.`);
        toast.success("The estimate is ready.");
      }
      if (next.status === "failed") {
        setStatus(next.error || "The estimate failed.");
        toast.error(next.error || "The estimate failed.");
      }
    };
    const start = window.setTimeout(() => void pull(), 1500);
    const timer = window.setInterval(() => void pull(), 4000);
    return () => {
      controller.abort();
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, [estimateJobId, estimateJobStatus, loadEstimateHistory]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const jobs = await loadEstimateHistory(controller.signal);
      if (!jobs || controller.signal.aborted) return;
      const running = jobs.find((job) => job.status === "running");
      setEstimateJob((current) => current?.bidId === bid.id && current.status === "running" ? current : running ?? null);
    })();
    return () => controller.abort();
  }, [bid.id, loadEstimateHistory]);

  const estimateRunning = estimating || estimateJob?.status === "running";
  const openedEstimate = estimateHistory.find((job) => job.id === openedEstimateId) ?? (estimateJob?.id === openedEstimateId ? estimateJob : null);
  const freshEstimate = !estimateSeen && estimateJob?.status === "ready" && estimateJob.result ? estimateJob : null;
  const shownEstimate = openedEstimate?.status === "ready" && openedEstimate.result ? openedEstimate : freshEstimate;

  const exportCsv = useCallback(() => {
    const rows = estimateRows(bid, viewId);
    const lines = [["Condition", "Qty 1", "Unit", "Material", "Labor", "Sub", "Total"].join(",")];
    for (const row of rows) {
      lines.push([row.condition.name, row.qty.q1, row.condition.unit1, row.condition.priceMaterial, row.condition.priceLabor, row.condition.priceSub, row.total].map(csvEscape).join(","));
    }
    downloadText(`${bid.name}-estimate.csv`, lines.join("\n"), "text/csv");
  }, [bid, viewId]);

  const deleteSelected = useCallback(() => {
    const objectIds = picked.length ? picked : selection?.kind === "object" ? [selection.id] : [];
    if (!selection && !objectIds.length) return;
    updateBid(bid.id, (next) => {
      if (objectIds.length) next.objects = next.objects.filter((item) => !objectIds.includes(item.id) && !objectIds.includes(item.parentObjectId ?? ""));
      if (selection?.kind === "annotation") next.annotations = next.annotations.filter((item) => item.id !== selection.id);
      if (selection?.kind === "zone") next.zones = next.zones.filter((item) => item.id !== selection.id);
      if (selection?.kind === "comment") next.comments = next.comments.filter((item) => item.id !== selection.id);
      if (selection?.kind === "marker") {
        const group = next.typicalGroups.find((item) => item.id === selection.groupId);
        if (group) group.markers = group.markers.filter((item) => item.id !== selection.id);
      }
    });
    setSelection(null);
    setPicked([]);
  }, [bid.id, picked, selection, updateBid]);

  const objectIds = useCallback(() => {
    if (!page) return [] as string[];
    return picked.length ? picked : selection?.kind === "object" ? [selection.id] : [];
  }, [page, picked, selection]);

  const copyPicked = useCallback(() => {
    const ids = objectIds();
    clipRef.current = bid.objects.filter((object) => ids.includes(object.id)).map((object) => structuredClone(object));
    if (clipRef.current.length) toast.success(`Copied ${clipRef.current.length}`);
  }, [bid.objects, objectIds]);

  const pasteClip = useCallback(() => {
    if (!page || !clipRef.current.length || locked) return;
    const sourcePage = bid.pages.find((item) => item.id === clipRef.current[0]?.pageId);
    if (sourcePage && Math.abs(sourcePage.scale.pointsPerUnit - page.scale.pointsPerUnit) > 0.01) {
      toast.error("Paste onto a sheet with the same scale");
      return;
    }
    const copies: TakeoffObject[] = [];
    for (const object of clipRef.current) {
      if (object.parentObjectId && !clipRef.current.some((item) => item.id === object.parentObjectId)) continue;
      const points = object.points.map((point) => ({ x: point.x + 24, y: point.y + 24 }));
      const backouts = object.backouts.map((ring) => ring.map((point) => ({ x: point.x + 24, y: point.y + 24 })));
      const inside = points.concat(backouts.flat()).every((point) => point.x >= 0 && point.y >= 0 && point.x <= page.width && point.y <= page.height);
      if (!inside) {
        toast.error("That takeoff does not fit on this sheet");
        return;
      }
      copies.push({ ...structuredClone(object), id: newId(), pageId: page.id, viewId, points, backouts });
    }
    if (!copies.length) return;
    updateBid(bid.id, (next) => { next.objects.push(...copies); });
    setPicked(copies.map((object) => object.id));
    setSelection({ kind: "object", id: copies[0].id });
  }, [bid.id, bid.pages, locked, page, updateBid, viewId]);

  const selectAll = useCallback(() => {
    if (!page) return;
    const ids = bid.objects.filter((object) => object.pageId === page.id && object.viewId === viewId).map((object) => object.id);
    setPicked(ids);
    if (ids[0]) setSelection({ kind: "object", id: ids[0] });
  }, [bid.objects, page, viewId]);

  const rotatePicked = useCallback(() => {
    const ids = objectIds();
    if (!ids.length || locked) return;
    updateBid(bid.id, (next) => {
      for (const object of next.objects) {
        if (!ids.includes(object.id)) continue;
        const origin = objectCentroid(object);
        object.points = rotatePoints(object.points, 90, origin);
        object.backouts = object.backouts.map((ring) => rotatePoints(ring, 90, origin));
      }
    });
  }, [bid.id, locked, objectIds, updateBid]);

  const insertVertex = useCallback(() => {
    const id = selection?.kind === "object" ? selection.id : picked[0];
    if (!id || locked) return;
    updateBid(bid.id, (next) => {
      const object = next.objects.find((item) => item.id === id);
      if (!object || object.points.length < 2) return;
      const a = object.points[0];
      const b = object.points[1];
      object.points.splice(1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    });
  }, [bid.id, locked, picked, selection, updateBid]);

  const gotoPage = useCallback(() => {
    const answer = window.prompt("Go to page number", "1");
    if (!answer) return;
    const target = bid.pages[Number(answer) - 1];
    if (target) choosePage(target.id);
    else toast.error("That page number is not in this bid.");
  }, [bid.pages, choosePage]);

  useImperativeHandle(ref, () => ({
    setTool,
    fit,
    zoomBy: zoomCenter,
    importPdf: () => fileRef.current?.click(),
    exportCsv,
    deleteSelected,
  }), [deleteSelected, exportCsv, fit, zoomCenter]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      const shortcut: Partial<Record<string, StudioTool>> = {
        v: "select",
        h: "pan",
        t: "takeoff",
        k: "calibrate",
      };
      const next = shortcut[event.key.toLowerCase()];
      if (next && !event.ctrlKey && !event.metaKey) chooseTool(next);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") { event.preventDefault(); selectAll(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") { event.preventDefault(); copyPicked(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") { event.preventDefault(); pasteClip(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") { event.preventDefault(); copyPicked(); pasteClip(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g") { event.preventDefault(); gotoPage(); }
      if (event.key === "+" || event.key === "=") zoomCenter(1.1);
      if (event.key === "-" || event.key === "_") zoomCenter(1 / 1.1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chooseTool, copyPicked, gotoPage, pasteClip, selectAll, zoomCenter]);

  useEffect(() => {
    paintedZoomRef.current = zoom;
    const scroller = scrollerRef.current;
    const pending = pendingScrollRef.current;
    if (pending && Math.abs(pending.target - zoom) < 0.0001) {
      pendingScrollRef.current = null;
      zoomRef.current = zoom;
      if (scroller) {
        scroller.scrollLeft = pending.left;
        scroller.scrollTop = pending.top;
      }
      return;
    }
    if (!pending) zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let factor = 1;
    let x = 0;
    let y = 0;
    let queued = false;
    const flush = () => {
      queued = false;
      const step = factor;
      factor = 1;
      if (step !== 1) zoomAt(x, y, step);
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault();
      const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * scroller.clientHeight : event.deltaY;
      factor *= Math.min(1.35, Math.max(1 / 1.35, Math.exp(-pixels * 0.0018)));
      x = event.clientX;
      y = event.clientY;
      if (!queued) {
        queued = true;
        requestAnimationFrame(flush);
      }
    };
    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", onWheel);
  }, [page?.id, zoomAt]);

  const quantities = useMemo(
    () => (page ? quantityMap(bid, { viewId, pageId: page.id, areaId: filterArea && areaId ? areaId : undefined, multiplied: false }) : new Map()),
    [areaId, bid, filterArea, page, viewId],
  );

  const selectedObject = selection?.kind === "object" ? bid.objects.find((item) => item.id === selection.id) : undefined;
  const selectedCondition = selectedObject ? bid.conditions.find((item) => item.id === selectedObject.conditionId) : undefined;
  const scales = page ? scaleChoices(page.scale.style) : [];

  const sheetLabel = page ? [page.sheet, page.name].filter(Boolean).join(" · ") : "this sheet";

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[#dbe3ec] text-[#17324d]">
      {aiOpen ? (
        <Modal
          title="What should AI trace?"
          subtitle={`Only the checked conditions are sent, and only on ${sheetLabel}.`}
          onClose={() => { if (!sendingSheet) setAiOpen(false); }}
          footer={
            <>
              <button type="button" className="btn-secondary text-xs" onClick={() => setAiOpen(false)} disabled={sendingSheet}>Cancel</button>
              <button
                type="button"
                disabled={!aiIds.length || sendingSheet}
                onClick={() => void readSheet(aiIds)}
                className="rounded-md bg-[#c9a227] px-3 py-2 text-xs font-semibold text-[#3b2c00] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sendingSheet ? "Sending…" : "Trace selected"}
              </button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-[#17324d]">
            <p>Check the work you still need. A wall is traced as lines. A ceiling, floor, or roof is traced as a closed area. A count or attachment is one mark each. Anything you leave unchecked stays out of the prompt.</p>
            <p className="text-xs text-[#5c6f82]">The sheet stays open while AI works. Switch bids or refresh and the result waits in the AI list. Apply puts the marks on the AI layer. Undo removes that pass.</p>
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {bid.conditions.map((condition) => {
                const checked = aiIds.includes(condition.id);
                return (
                  <label key={condition.id} className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 ${checked ? "bg-[#fff6d8]" : "hover:bg-[#f4f7fa]"}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => setAiIds((current) => event.target.checked ? current.concat(condition.id) : current.filter((id) => id !== condition.id))}
                    />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: condition.color }} />
                    <span className="min-w-0 flex-1 truncate font-medium">{condition.name}</span>
                    <span className="rounded bg-[#e7eef6] px-1.5 py-0.5 text-[10px] font-semibold text-[#1e4d7b]">{styleLabel(condition.style)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </Modal>
      ) : null}
      {estimateOpen ? (
        <Modal title="Run estimate" subtitle={page ? `Only ${[page.sheet, page.name].filter(Boolean).join(" · ") || "this page"} is measured.` : "Open a page first."} onClose={() => setEstimateOpen(false)} footer={
          <button type="button" className="rounded-md bg-[#17324d] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50" disabled={estimating || !page} onClick={() => void runEstimate()}>Start</button>
        }>
          <div className="space-y-3 text-sm text-[#17324d]">
            <label className="block">Your instructions
              <textarea value={estimatePrompt} onChange={(event) => setEstimatePrompt(event.target.value)} rows={4} placeholder="Example: count only the upper cabinets, and treat the 36 inch opening as a pantry." className="mt-1 w-full rounded border border-[#c5d0db] px-2 py-1" />
            </label>
            <div className="flex flex-wrap gap-3">
              <label>Price group
                <select value={estimateGroup} onChange={(event) => setEstimateGroup(event.target.value)} className="mt-1 block h-8 max-w-full rounded border border-[#c5d0db] bg-white px-2">
                  {PRICE_GROUPS.map((group) => <option key={group.id} value={group.id}>{group.label}</option>)}
                </select>
              </label>
              <label>How many of this kitchen
                <input type="number" min={1} value={estimateCopies} onChange={(event) => setEstimateCopies(Math.max(1, Number(event.target.value) || 1))} className="mt-1 block h-8 w-24 rounded border border-[#c5d0db] px-2" />
              </label>
            </div>
            <p className="text-xs text-[#5c6f82]">This page is sent as magnified overlapping parts so the printed dimensions can be read. Your text is sent with those instructions. Yellow marks are ignored. Prices come from the catalog.</p>
          </div>
        </Modal>
      ) : null}
      {historyOpen ? (
        <EstimateHistoryModal
          jobs={estimateHistory}
          loaded={historyLoaded}
          error={historyError}
          onClose={() => setHistoryOpen(false)}
          onOpen={(job) => setOpenedEstimateId(job.id)}
          onRun={() => { setHistoryOpen(false); setEstimateOpen(true); }}
        />
      ) : null}
      {shownEstimate?.result ? (
        <EstimateResultModal
          bidName={bid.name}
          result={shownEstimate.result}
          when={estimateWhen(shownEstimate.createdAt)}
          onClose={() => {
            if (openedEstimateId) setOpenedEstimateId(null);
            else setEstimateSeen(true);
          }}
          onAgain={() => {
            setOpenedEstimateId(null);
            setEstimateSeen(true);
            setHistoryOpen(false);
            setEstimateOpen(true);
          }}
          onHistory={() => {
            setOpenedEstimateId(null);
            setEstimateSeen(true);
            setHistoryOpen(true);
            void loadEstimateHistory();
          }}
        />
      ) : null}
      {helpOpen ? (
        <Modal title="What the buttons do" subtitle="Hover a button for the short version. This list is the full one." onClose={() => setHelpOpen(false)}>
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto text-sm text-[#17324d]">
            {TOOLS.map((item) => (
              <li key={item.id} className="flex items-start gap-2">
                <Icon name={item.icon} className="mt-0.5 h-4 w-4 shrink-0" />
                <span><span className="font-semibold">{item.label}.</span> {item.title}</span>
              </li>
            ))}
            <li className="flex items-start gap-2"><Icon name="link" className="mt-0.5 h-4 w-4 shrink-0" /><span><span className="font-semibold">Continuous.</span> Right-click saves the wall and the next click continues from its end. Right-click again to stop.</span></li>
            <li className="flex items-start gap-2"><Icon name="square" className="mt-0.5 h-4 w-4 shrink-0" /><span><span className="font-semibold">Backout.</span> Select an area, trace an opening inside it, then right-click. That opening is deducted.</span></li>
            <li className="flex items-start gap-2"><Icon name="frame" className="mt-0.5 h-4 w-4 shrink-0" /><span><span className="font-semibold">Align grid.</span> Drag a gridded area to shift its tile pattern. Other takeoff snaps by half a unit.</span></li>
            <li className="flex items-start gap-2"><Icon name="spark" className="mt-0.5 h-4 w-4 shrink-0" /><span><span className="font-semibold">Simplify.</span> Select a line or area. Points that sit on a straight line are removed.</span></li>
            <li className="flex items-start gap-2"><Icon name="table" className="mt-0.5 h-4 w-4 shrink-0" /><span><span className="font-semibold">Run Estimate.</span> Counts the cabinets on the open page, then prices them from the catalog. Your note is sent with the measuring instructions.</span></li>
            <li className="flex items-start gap-2"><Icon name="list" className="mt-0.5 h-4 w-4 shrink-0" /><span><span className="font-semibold">Estimates.</span> Opens the saved estimates for this bid. Each run stays with the bid.</span></li>
            <li className="flex items-start gap-2"><Icon name="message" className="mt-0.5 h-4 w-4 shrink-0" /><span><span className="font-semibold">Help.</span> Opens this list.</span></li>
          </ul>
        </Modal>
      ) : null}
      <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void importPdf(file).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Could not open that PDF"));
        event.target.value = "";
      }} />
      <div className="flex items-center gap-0.5 overflow-x-auto border-b border-[#c5d0db] bg-[#f4f7fa] px-2 py-1">
        <IconButton label="Undo" name="undo" onClick={() => undo()} />
        <IconButton label="Redo" name="redo" onClick={() => redo()} />
        <span className="mx-1 h-5 w-px shrink-0 bg-[#c5d0db]" />
        <IconButton label="Cover sheet" name="folder" onClick={onCover} />
        <IconButton label="Import PDF" name="upload" onClick={() => fileRef.current?.click()} />
        <IconButton label="Name sheets from the PDF text" name="type" onClick={() => void nameSheets()} />
        <button
          type="button"
          title={aiBusy ? "AI is already reading a sheet" : "AI traces the conditions you choose on this sheet"}
          disabled={aiBusy}
          onClick={openAi}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#c9a227] px-2.5 py-1.5 text-[11px] font-semibold text-[#3b2c00] shadow-sm hover:bg-[#dbb63a] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icon name="spark" className="h-3.5 w-3.5" />
          {aiRunning ? "Working" : sendingSheet ? "Sending" : "AI"}
        </button>
        <button
          type="button"
          title="Measure the page you are on, then price it from the catalog"
          disabled={estimateRunning}
          onClick={() => setEstimateOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#17324d] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#17324d] hover:bg-[#e7eef6] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icon name="table" className="h-3.5 w-3.5" />
          {estimateRunning ? "Estimating" : "Run Estimate"}
        </button>
        <button
          type="button"
          title="Saved estimates for this bid"
          onClick={() => {
            setHistoryOpen(true);
            void loadEstimateHistory();
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#c5d0db] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#17324d] hover:bg-[#e7eef6]"
        >
          <Icon name="list" className="h-3.5 w-3.5" />
          Estimates
          {estimateHistory.length ? <span className="rounded bg-[#e7eef6] px-1 text-[10px]">{estimateHistory.length}</span> : null}
        </button>
        <span className="mx-1 h-5 w-px shrink-0 bg-[#c5d0db]" />
        <IconButton label="Fit width" name="fitWidth" onClick={() => fit("width")} />
        <IconButton label="Fit page" name="fitPage" onClick={() => fit("page")} />
        <IconButton label="Zoom out. The mouse wheel does this too." name="zoomOut" onClick={() => zoomCenter(1 / 1.1)} />
        <IconButton label="Zoom in. The mouse wheel does this too." name="zoomIn" onClick={() => zoomCenter(1.1)} />
        <span className="mx-1 h-5 w-px shrink-0 bg-[#c5d0db]" />
        <IconButton label={conditionsOpen || layersOpen ? "Collapse panels" : "Show panels"} name="panels" active={conditionsOpen || layersOpen} onClick={() => {
          setDockMoved(true);
          const open = !(conditionsOpen || layersOpen);
          setConditionsOpen(open);
          setLayersOpen(open);
        }} />
        <IconButton label="Legend" name="list" active={legend} onClick={() => setLegend((open) => !open)} />
        <IconButton label="Rotate 90" name="rotate" onClick={rotatePicked} />
        <IconButton label="Insert vertex" name="vertex" onClick={insertVertex} />
        {locked ? <span className="ml-1 inline-flex items-center gap-1 rounded bg-[#9f1239] px-2 py-1 text-[11px] font-semibold text-white" title="This job status is locked"><Icon name="lock" className="h-3.5 w-3.5" /> Locked</span> : null}
        <select value={viewId} onChange={(event) => onView(event.target.value)} className="h-7 rounded border border-[#c5d0db] bg-white px-1 text-[11px]">
          <option value={BASE_VIEW}>Base bid</option>
          {bid.children.map((child) => (
            <option key={child.id} value={child.id}>{child.kind === "alternate" ? "Alt" : "CO"}: {child.name}</option>
          ))}
        </select>
        {page ? (
          <select
            value={page.scale.label}
            onChange={(event) => {
              const choice = scales.find((item) => item.label === event.target.value);
              if (!choice) return;
              updateBid(bid.id, (next) => {
                const target = next.pages.find((item) => item.id === page.id);
                if (target) target.scale = { ...target.scale, label: choice.label, pointsPerUnit: choice.pointsPerUnit, verified: false };
              });
            }}
            className="h-7 max-w-40 rounded border border-[#c5d0db] bg-white px-1 text-[11px]"
          >
            {scales.map((scale) => <option key={scale.label}>{scale.label}</option>)}
          </select>
        ) : null}
        <IconButton label="Mark scale verified" name="check" onClick={() => page && updateBid(bid.id, (next) => {
          const target = next.pages.find((item) => item.id === page.id);
          if (target) target.scale.verified = true;
        })} />
        {page ? (
          <select
            value={page.overlayPageId}
            title="Overlay another sheet. Red is only on this sheet. Blue is only on the overlay."
            onChange={(event) => updateBid(bid.id, (next) => {
              const target = next.pages.find((item) => item.id === page.id);
              if (target) target.overlayPageId = event.target.value;
            })}
            className="h-7 max-w-36 rounded border border-[#c5d0db] bg-white px-1 text-[11px]"
          >
            <option value="">No overlay</option>
            {bid.pages.filter((item) => item.id !== page.id && item.pdfPageIndex != null).map((item) => (
              <option key={item.id} value={item.id}>{item.sheet || item.name}</option>
            ))}
          </select>
        ) : null}
        <select value={areaId} onChange={(event) => setAreaId(event.target.value)} className="h-7 max-w-36 rounded border border-[#c5d0db] bg-white px-1 text-[11px]" title="New takeoff is assigned to this area">
          <option value="">No area</option>
          {areasInOrder(bid).map(({ area, depth }) => <option key={area.id} value={area.id}>{"—".repeat(depth)}{area.name}</option>)}
          {bid.typicalAreas.map((area) => <option key={area.id} value={area.id}>Typical: {area.name}</option>)}
        </select>
      </div>
      {page ? (
        <div className="flex flex-wrap items-center gap-1 border-b border-[#c5d0db] bg-white px-2 py-1 text-[11px]">
          <label className="flex items-center gap-1 text-[#5c6f82]">
            Page size
            <select
              value={PAGE_SIZES.some((size) => size.id === page.pageSize) ? page.pageSize : "Custom"}
              onChange={(event) => {
                const size = PAGE_SIZES.find((item) => item.id === event.target.value);
                updateBid(bid.id, (next) => {
                  const target = next.pages.find((item) => item.id === page.id);
                  if (!target) return;
                  target.pageSize = size?.id ?? "";
                  const hasTakeoff = next.objects.some((item) => item.pageId === target.id) || next.annotations.some((item) => item.pageId === target.id);
                  if (size && target.pdfPageIndex == null && !hasTakeoff) {
                    target.width = size.width;
                    target.height = size.height;
                  }
                });
              }}
              className="h-7 rounded border border-[#c5d0db] bg-white px-1 text-[#17324d]"
            >
              <option value="Custom">Custom</option>
              {PAGE_SIZES.map((size) => <option key={size.id} value={size.id}>{size.id}</option>)}
            </select>
          </label>
          <IconButton label="Previous sheet" name="chevronLeft" onClick={() => pageIndex > 0 && choosePage(bid.pages[pageIndex - 1].id)} />
          <select value={page.id} onChange={(event) => choosePage(event.target.value)} className="h-7 max-w-[14rem] rounded border border-[#1e4d7b] bg-white px-1 font-semibold">
            {bid.pages.map((item, index) => (
              <option key={item.id} value={item.id}>{index + 1}-{item.name}{item.sheet ? ` (${item.sheet})` : ""}</option>
            ))}
          </select>
          <IconButton label="Next sheet" name="chevronRight" onClick={() => pageIndex >= 0 && pageIndex < bid.pages.length - 1 && choosePage(bid.pages[pageIndex + 1].id)} />
          <span className="ml-auto font-semibold">{page.scale.label}</span>
          <span>{Math.round(zoom * 100)}%</span>
        </div>
      ) : null}
      <div className="flex gap-1 overflow-x-auto border-b border-[#c5d0db] bg-white px-2 py-1">
        {TOOLS.map((item) => (
          <motion.button
            key={item.id}
            type="button"
            title={item.title}
            onClick={() => chooseTool(item.id)}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            transition={{ duration: 0.12 }}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-[11px] font-semibold ${activeTool === item.id ? "bg-[#1e4d7b] text-white" : "bg-[#eef2f6] text-[#17324d] hover:bg-[#e1e8f0]"}`}
          >
            <Icon name={item.icon} className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{item.label}</span>
          </motion.button>
        ))}
        <IconButton label="Continuous segments. Right-click saves the run and the next click continues from its end." name="link" active={continuous} onClick={() => {
          const next = !continuous;
          setContinuous(next);
          setStatus(next ? "Continuous is on. Right-click saves this run and the next click starts from its end." : "Continuous is off. Right-click saves the run and stops.");
        }} />
        <IconButton label="Backout. Select an area, trace an opening inside it, then right-click to cut it out." name="square" active={backout} onClick={() => {
          const next = !backout;
          setBackout(next);
          if (next) {
            chooseTool("takeoff");
            setStatus("Backout is on. Select the area, trace the opening inside it, then right-click.");
          } else setStatus("Backout is off.");
        }} />
        <IconButton label="Align grid. Drag a gridded area to shift its pattern, or drag any takeoff to snap by half a unit." name="frame" active={alignGrid} onClick={() => {
          const next = !alignGrid;
          setAlignGrid(next);
          setStatus(next ? "Align grid is on. Drag a gridded area to shift the pattern. Other takeoff snaps by half a unit." : "Align grid is off.");
        }} />
        <IconButton label="Simplify corners. Drops points that sit on a straight line." name="spark" onClick={() => {
          const ids = picked.length ? picked : selection?.kind === "object" ? [selection.id] : [];
          if (!ids.length) {
            setStatus("Select a line or area, then simplify its corners.");
            return;
          }
          let changed = 0;
          updateBid(bid.id, (next) => {
            for (const id of ids) {
              const object = next.objects.find((item) => item.id === id);
              const spec = object ? next.conditions.find((item) => item.id === object.conditionId) : undefined;
              if (!object || !spec) continue;
              const simplified = simplifyPath(object.points, 1.5, spec.style === "area");
              if (simplified.length !== object.points.length) {
                object.points = simplified;
                changed += 1;
              }
            }
          });
          setStatus(changed ? `Straightened ${changed} ${changed === 1 ? "object" : "objects"}.` : "Those corners are already straight.");
        }} />
        <IconButton label="What the buttons do" name="message" active={helpOpen} onClick={() => setHelpOpen(true)} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
          <motion.aside
            initial={false}
            animate={dockWide ? { width: conditionsOpen ? 224 : 36 } : { width: "100%" }}
            transition={{ duration: dockMoved ? 0.28 : 0, ease: [0.22, 1, 0.36, 1] }}
            className={`flex min-h-0 w-full shrink flex-col overflow-hidden border-b border-[#c5d0db] bg-white xl:border-b-0 xl:border-r ${conditionsOpen ? "max-h-32 xl:max-h-none" : ""} ${dockWide ? "" : conditionsOpen ? "xl:w-56" : "xl:w-9"}`}
          >
            <div className={`flex items-center gap-1 border-b border-[#e6ebf0] p-1 ${conditionsOpen ? "flex-wrap" : "xl:flex-col"}`}>
              <motion.button type="button" whileHover={{ y: -1 }} whileTap={{ scale: 0.96 }} className="rounded px-1.5 py-1 text-[10px] font-semibold text-[#1e4d7b] hover:bg-[#eef2f6]" onClick={toggleConditions}>
                {conditionsOpen ? "Hide" : "Bids"}
              </motion.button>
              {conditionsOpen ? ([["bid", "Bid"], ["conditions", "Conditions"], ["zones", "Zones"]] as const).map(([id, label]) => (
                <motion.button key={id} type="button" onClick={() => setDockTab(id)} whileHover={{ y: -1 }} whileTap={{ scale: 0.97 }} className={`rounded px-1.5 py-1 text-[10px] font-semibold ${dockTab === id ? "bg-[#1e4d7b] text-white" : "text-[#5c6f82] hover:bg-[#eef2f6]"}`}>{label}</motion.button>
              )) : null}
            </div>
            <AnimatePresence initial={false}>
            {conditionsOpen ? (
            <motion.div
              key="conditions"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="min-h-0 overflow-hidden xl:flex-1"
            >
            <div className="max-h-32 overflow-y-auto p-2 text-xs xl:max-h-none xl:h-full">
              {dockTab === "conditions" ? (
                <ConditionsDock
                  bid={bid}
                  conditionId={activeConditionId}
                  quantities={quantities}
                  filterArea={filterArea}
                  onFilter={setFilterArea}
                  alsoIds={alsoIds}
                  onAlso={(id, on) => setAlsoIds((current) => on ? current.concat(id) : current.filter((item) => item !== id))}
                  onPick={(id) => {
                    setConditionId(id);
                    setAlsoIds((current) => current.filter((item) => item !== id));
                    chooseTool("takeoff");
                    setReadout("");
                    const condition = bid.conditions.find((item) => item.id === id);
                    const how = condition?.style === "area"
                      ? "Click the corners, then right-click to close the area."
                      : condition?.style === "count"
                        ? "Click once for each item."
                        : condition?.style === "attachment"
                          ? "Click on the parent wall or area."
                          : "Click each point, then right-click to finish the line.";
                    setStatus(`${condition?.name ?? "Condition"} · ${styleLabel(condition?.style ?? "linear")}. ${how}`);
                  }}
                  onEdit={onEditCondition}
                  onDelete={(id) => updateBid(bid.id, (next) => {
                    next.conditions = next.conditions.filter((item) => item.id !== id);
                    next.objects = next.objects.filter((item) => item.conditionId !== id);
                  })}
                />
              ) : null}
              {dockTab === "zones" ? (
                <div className="space-y-2">
                  <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => {
                    const id = newId();
                    updateBid(bid.id, (next) => {
                      next.zones.push({
                        id,
                        name: `Zone ${next.zones.length + 1}`,
                        layerId: next.layers.find((layer) => layer.name === "Zones")?.id ?? "",
                        color: "#7c3aed",
                        negative: false,
                        pageId: page?.id ?? "",
                        points: [],
                        notes: "",
                      });
                    });
                    setZoneId(id);
                    chooseTool("zone");
                  }}>Add zone</button>
                  {bid.zones.map((zone) => (
                    <div key={zone.id} className={`rounded border px-2 py-1 ${zoneId === zone.id ? "border-[#1e4d7b]" : "border-[#e6ebf0]"}`}>
                      <button type="button" className="font-semibold" onClick={() => { setZoneId(zone.id); chooseTool("zone"); choosePage(zone.pageId); }}>{zone.name}</button>
                      <label className="mt-1 flex items-center gap-1">
                        <input type="checkbox" checked={zone.negative} onChange={(event) => updateBid(bid.id, (next) => {
                          const target = next.zones.find((item) => item.id === zone.id);
                          if (target) target.negative = event.target.checked;
                        })} />
                        Count as negative
                      </label>
                    </div>
                  ))}
                </div>
              ) : null}
              {dockTab === "bid" ? (
                <div className="space-y-2">
                  <button type="button" className={`block w-full rounded px-2 py-1 text-left ${viewId === BASE_VIEW ? "bg-[#e7eef5] font-semibold" : ""}`} onClick={() => onView(BASE_VIEW)}>Base bid</button>
                  <p className="font-semibold text-[#5c6f82]">Alternates</p>
                  {bid.children.filter((child) => child.kind === "alternate").map((child) => (
                    <ChildRow key={child.id} bid={bid} childId={child.id} active={viewId === child.id} onOpen={() => onView(child.id)} />
                  ))}
                  <button type="button" className="text-[#1e4d7b]" onClick={() => onView(addChild(bid.id, "alternate"))}>Add alternate</button>
                  <p className="font-semibold text-[#5c6f82]">Change orders</p>
                  {bid.children.filter((child) => child.kind === "changeOrder").map((child) => (
                    <ChildRow key={child.id} bid={bid} childId={child.id} active={viewId === child.id} onOpen={() => onView(child.id)} />
                  ))}
                  <button type="button" className="text-[#1e4d7b]" onClick={() => onView(addChild(bid.id, "changeOrder"))}>Add change order</button>
                  <p className="font-semibold text-[#5c6f82]">Pages</p>
                  {bid.pages.map((item, index) => (
                    <button key={item.id} type="button" onClick={() => choosePage(item.id)} className={`block w-full rounded px-2 py-1 text-left ${item.id === page?.id ? "bg-[#e7eef5] font-semibold" : "hover:bg-[#f4f7fa]"}`}>
                      {index + 1}. {item.sheet ? `${item.sheet} ` : ""}{item.name}
                      <span className="block text-[10px] font-normal text-[#5c6f82]">{item.scale.label}{item.scale.verified ? " · verified" : ""}{item.pageSize ? ` · ${item.pageSize}` : ""}</span>
                    </button>
                  ))}
                  <button type="button" className="text-[#1e4d7b]" onClick={() => {
                    const created = blankPage(bid.unitSystem, bid.pages.length + 1);
                    updateBid(bid.id, (next) => next.pages.push(created));
                    choosePage(created.id);
                  }}>Add blank sheet</button>
                  <p className="font-semibold text-[#5c6f82]">Notes</p>
                  <input value={author} onChange={(event) => setAuthor(event.target.value)} className="h-7 w-full rounded border border-[#c5d0db] px-2" placeholder="Your name" />
                  {bid.comments.map((comment) => (
                    <button key={comment.id} type="button" className="block w-full rounded border border-[#e6ebf0] px-2 py-1 text-left" onClick={() => { choosePage(comment.pageId); setSelection({ kind: "comment", id: comment.id }); }}>
                      <span className="font-semibold">{comment.author}</span>
                      <span className="block text-[#5c6f82]">{comment.text}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            </motion.div>
            ) : null}
            </AnimatePresence>
          </motion.aside>
        <div ref={scrollerRef} className="min-h-0 min-w-0 flex-1 overflow-auto">
          <div className="inline-block p-2 sm:p-4">
            {page ? (
              <PlanStage
                bid={bid}
                viewId={viewId}
                page={page}
                pdfBytes={pdfBytes}
                zoom={zoom}
                tool={activeTool}
                conditionId={activeConditionId}
                alsoConditionIds={alsoIds}
                areaId={areaId}
                continuous={continuous}
                backout={backout}
                alignGrid={alignGrid}
                author={author}
                zoneId={zoneId}
                groupId={groupId}
                legend={legend}
                selection={selection}
                selectedIds={picked.length ? picked : selection?.kind === "object" ? [selection.id] : []}
                snapDegrees={options.snapAngle}
                snapDegreesShift={options.snapAngleShift}
                showRightAngle={options.showRightAngle}
                locked={locked}
                scrollerRef={scrollerRef}
                onTool={chooseTool}
                onSelect={(next, meta) => {
                  setSelection(next);
                  if (next?.kind === "object") {
                    setPicked((current) => meta?.shift
                      ? (current.includes(next.id) ? current.filter((id) => id !== next.id) : current.concat(next.id))
                      : [next.id]);
                  } else if (!meta?.shift) setPicked([]);
                }}
                onStatus={onStatus}
                onReadout={setReadout}
                onPage={choosePage}
              />
            ) : (
              <p className="text-sm">Add a sheet from the cover page.</p>
            )}
          </div>
        </div>
          <motion.aside
            initial={false}
            animate={dockWide ? { width: layersOpen ? 176 : 36 } : { width: "100%" }}
            transition={{ duration: dockMoved ? 0.28 : 0, ease: [0.22, 1, 0.36, 1] }}
            className={`min-h-0 w-full shrink overflow-hidden border-t border-[#c5d0db] bg-white text-xs xl:border-t-0 xl:border-l ${layersOpen ? "max-h-28 xl:max-h-none" : ""} ${dockWide ? "" : layersOpen ? "xl:w-44" : "xl:w-9"}`}
          >
            <div className={`flex items-center p-1 ${layersOpen ? "justify-between" : "justify-center xl:flex-col"}`}>
              <motion.button type="button" whileHover={{ y: -1 }} whileTap={{ scale: 0.96 }} className="rounded px-1.5 py-1 text-[10px] font-semibold text-[#1e4d7b] hover:bg-[#eef2f6]" onClick={toggleLayers}>
                {layersOpen ? "Hide" : "Layers"}
              </motion.button>
            </div>
            <AnimatePresence initial={false}>
            {layersOpen ? (
            <motion.div
              key="layers"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
            <div className="max-h-28 space-y-2 overflow-y-auto p-2 xl:max-h-none">
              <div className="mb-1 flex items-center justify-between">
                <p className="flex items-center gap-1 font-semibold"><Icon name="layers" className="h-3.5 w-3.5" /> Layers</p>
                <IconButton label="Add layer" name="plus" onClick={() => updateBid(bid.id, (next) => {
                  next.layers.push({ id: newId(), name: `Layer ${next.layers.length + 1}`, color: "#334155", visible: true, locked: false, system: false });
                })} />
              </div>
              {bid.layers.map((layer) => (
                <div key={layer.id} className="mt-0.5 flex items-center gap-0.5 rounded px-0.5 hover:bg-[#f4f7fa]">
                  <IconButton
                    label={layer.visible ? "Hide layer" : "Show layer"}
                    name={layer.visible ? "eye" : "eyeOff"}
                    onClick={() => updateBid(bid.id, (next) => {
                      const target = next.layers.find((item) => item.id === layer.id);
                      if (target) target.visible = !target.visible;
                    })}
                  />
                  <IconButton
                    label={layer.locked ? "Unlock layer" : "Lock layer"}
                    name={layer.locked ? "lock" : "unlock"}
                    active={layer.locked}
                    onClick={() => updateBid(bid.id, (next) => {
                      const target = next.layers.find((item) => item.id === layer.id);
                      if (target) target.locked = !target.locked;
                    })}
                  />
                  <span className="mx-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: layer.color }} />
                  <span className={`min-w-0 flex-1 truncate ${layer.visible ? "" : "text-[#94a3b8]"}`}>{layer.name}{layer.name === "AI" ? " tag" : ""}</span>
                </div>
              ))}
            <Properties bid={bid} selection={selection} onDelete={deleteSelected} onPage={choosePage} />
            {bid.typicals === "groups" ? (
              <label className="block space-y-1">
                Typical group
                <select value={groupId} onChange={(event) => setGroupId(event.target.value)} className="h-7 w-full rounded border border-[#c5d0db] bg-white px-1">
                  <option value="">Select</option>
                  {bid.typicalGroups.map((group) => <option key={group.id} value={group.id}>{group.name} ({group.markers.length})</option>)}
                </select>
              </label>
            ) : null}
            {selectedCondition ? <p className="text-[#5c6f82]">{selectedCondition.name}</p> : null}
            </div>
            </motion.div>
            ) : null}
            </AnimatePresence>
          </motion.aside>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#9aa8b5] bg-[#e7edf3] px-2 py-1 text-[10px] text-[#17324d]">
        <span>{new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
        <span>{pageIndex >= 0 ? `Page ${pageIndex + 1} of ${bid.pages.length}` : "No page"}</span>
        <span>{page ? `Image (${Math.round(page.width / 72)} x ${Math.round(page.height / 72)})` : ""}</span>
        <span>Length: {readout || "—"}</span>
        <span>{Math.round(zoom * 100)}%</span>
        <span className="min-w-0 flex-1 truncate">{status}</span>
        <span className="shrink-0">{bid.estimator || "Takeoff"} · {viewLabel(bid, viewId)}</span>
      </div>
    </div>
  );
});

function ConditionsDock({
  bid,
  conditionId,
  quantities,
  filterArea,
  onFilter,
  alsoIds,
  onAlso,
  onPick,
  onEdit,
  onDelete,
}: {
  bid: Bid;
  conditionId: string;
  alsoIds: string[];
  quantities: ReturnType<typeof quantityMap>;
  filterArea: boolean;
  onFilter: (value: boolean) => void;
  onAlso: (id: string, on: boolean) => void;
  onPick: (id: string) => void;
  onEdit: (id: string | null) => void;
  onDelete: (id: string) => void;
}) {
  const updateBid = useOst((state) => state.updateBid);
  const [styleFilter, setStyleFilter] = useState<"all" | Condition["style"]>("all");
  const activeStyle = bid.conditions.find((item) => item.id === conditionId)?.style;
  const visible = bid.conditions.filter((condition) => styleFilter === "all" || condition.style === styleFilter);
  const groups = new Map<string, Condition[]>();
  for (const condition of visible) {
    const key = condition.folder ? `${condition.folder} / ${condition.type || "General"}` : condition.type || "General";
    groups.set(key, (groups.get(key) ?? []).concat(condition));
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-1">
        <IconButton label="New condition" name="plus" onClick={() => onEdit(null)} />
        <IconButton label="Edit condition" name="pencil" onClick={() => conditionId && onEdit(conditionId)} />
        <IconButton label="Duplicate condition" name="copy" onClick={() => {
          const source = bid.conditions.find((item) => item.id === conditionId);
          if (!source) return;
          const copy = { ...structuredClone(source), id: newId(), name: `${source.name} copy` };
          updateBid(bid.id, (next) => {
            const used = new Set(next.conditions.map((item) => item.number));
            let number = next.conditions.reduce((top, item) => {
              const value = Number.parseInt(item.number, 10);
              return Number.isFinite(value) ? Math.max(top, value + 1) : top;
            }, 1);
            while (used.has(String(number))) number += 1;
            copy.number = String(number);
            next.conditions.push(copy);
          });
        }} />
        <IconButton label="Delete condition" name="trash" danger onClick={() => conditionId && onDelete(conditionId)} />
      </div>
      <div className="flex flex-wrap gap-1">
        {(["all", "linear", "area", "count", "attachment"] as const).map((style) => (
          <button
            key={style}
            type="button"
            onClick={() => setStyleFilter(style)}
            className={`rounded px-2 py-1 text-[10px] font-semibold ${styleFilter === style ? "bg-[#1e4d7b] text-white" : "bg-[#eef2f6] text-[#17324d] hover:bg-[#e1e8f0]"}`}
          >
            {style === "all" ? "All styles" : styleLabel(style)}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-1 text-[11px] text-[#5c6f82]">
        <input type="checkbox" checked={filterArea} onChange={(event) => onFilter(event.target.checked)} />
        Quantities for the selected area only
      </label>
      {bid.typicalGroups.length ? (
        <div className="mb-2">
          <p className="bg-[#e8eef4] px-1 py-0.5 text-[10px] font-semibold">Typical Groups</p>
          {bid.typicalGroups.map((group) => (
            <p key={group.id} className="truncate px-1 py-0.5">{group.name} · {group.markers.length} markers</p>
          ))}
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[20rem] border-collapse text-left text-[11px]">
          <thead className="sticky top-0 bg-[#e8eef4] text-[10px] uppercase tracking-wide text-[#5c6f82]">
            <tr>
              <th className="w-4 px-1 py-1" />
              <th className="px-1 py-1">No.</th>
              <th className="px-1 py-1">Name</th>
              <th className="px-1 py-1">Style</th>
              <th className="px-1 py-1 text-right">Qty 1</th>
              <th className="px-1 py-1 text-right">Qty 2</th>
            </tr>
          </thead>
          <tbody>
            {[...groups.entries()].map(([name, conditions]) => (
              <Fragment key={name}>
                <tr>
                  <td colSpan={6} className="bg-[#f4f7fa] px-1 py-1 text-[10px] font-semibold text-[#17324d]">{name}</td>
                </tr>
                {conditions.map((condition) => {
                  const qty = quantities.get(condition.id);
                  const selected = condition.id === conditionId;
                  return (
                    <tr
                      key={condition.id}
                      onClick={() => onPick(condition.id)}
                      onDoubleClick={() => onEdit(condition.id)}
                      className={`cursor-pointer ${selected ? "bg-[#b9d4ef]" : "hover:bg-[#f4f7fa]"}`}
                    >
                      <td className="px-1" style={{ boxShadow: `inset 3px 0 0 ${condition.color}` }}>
                        <input
                          type="checkbox"
                          title={condition.style === activeStyle ? "Draw this condition together with the selected one" : "This style is different. Click the row to draw it."}
                          checked={selected || (condition.style === activeStyle && alsoIds.includes(condition.id))}
                          disabled={selected || condition.style !== activeStyle}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => onAlso(condition.id, event.target.checked)}
                        />
                      </td>
                      <td className="max-w-[4.5rem] truncate px-1 py-0.5">{condition.number}</td>
                      <td className="max-w-[9rem] truncate px-1 py-0.5">{condition.name}</td>
                      <td className="px-1 py-0.5">
                        <span className="rounded bg-[#e7eef6] px-1 py-0.5 text-[10px] font-semibold text-[#1e4d7b]">{styleLabel(condition.style)}</span>
                      </td>
                      <td className="whitespace-nowrap px-1 py-0.5 text-right">{formatQty(qty?.q1 ?? 0, bid.decimals)} {unitLabel(condition.unit1)}</td>
                      <td className="whitespace-nowrap px-1 py-0.5 text-right">{condition.quantity2 ? `${formatQty(qty?.q2 ?? 0, bid.decimals)} ${unitLabel(condition.unit2)}` : ""}</td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ChildRow({ bid, childId, active, onOpen }: { bid: Bid; childId: string; active: boolean; onOpen: () => void }) {
  const updateBid = useOst((state) => state.updateBid);
  const child = bid.children.find((item) => item.id === childId);
  if (!child) return null;
  return (
    <div className={`rounded px-2 py-1 ${active ? "bg-[#e7eef5]" : ""}`}>
      <button type="button" onClick={onOpen} className="font-semibold">{child.name}</button>
      <label className="mt-1 flex items-center gap-1">
        <input type="checkbox" checked={child.accepted} onChange={(event) => updateBid(bid.id, (next) => {
          const target = next.children.find((item) => item.id === child.id);
          if (target) target.accepted = event.target.checked;
        })} />
        Accepted
      </label>
    </div>
  );
}

function Properties({
  bid,
  selection,
  onDelete,
  onPage,
}: {
  bid: Bid;
  selection: Selection | null;
  onDelete: () => void;
  onPage: (pageId: string) => void;
}) {
  const updateBid = useOst((state) => state.updateBid);
  if (!selection) return <p className="text-[#5c6f82]">Nothing selected. Trace a condition or pick an object.</p>;
  if (selection.kind === "object") {
    const object = bid.objects.find((item) => item.id === selection.id);
    const condition = object ? bid.conditions.find((item) => item.id === object.conditionId) : undefined;
    if (!object || !condition) return null;
    return (
      <div className="space-y-2">
        <p className="font-semibold">{condition.name}</p>
        <label className="block">Area
          <select value={object.areaId} onChange={(event) => updateBid(bid.id, (next) => {
            const target = next.objects.find((item) => item.id === object.id);
            if (target) target.areaId = event.target.value;
          })} className="mt-1 h-7 w-full rounded border border-[#c5d0db] bg-white px-1">
            <option value="">Unassigned</option>
            {areasInOrder(bid).map(({ area }) => <option key={area.id} value={area.id}>{area.name}</option>)}
            {bid.typicalAreas.map((area) => <option key={area.id} value={area.id}>Typical: {area.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={object.negative} onChange={(event) => updateBid(bid.id, (next) => {
            const target = next.objects.find((item) => item.id === object.id);
            if (target) target.negative = event.target.checked;
          })} />
          Count as negative
        </label>
        {condition.manualLength ? (
          <label className="block">Manual length
            <input type="number" value={object.manualLength ?? ""} onChange={(event) => updateBid(bid.id, (next) => {
              const target = next.objects.find((item) => item.id === object.id);
              if (target) target.manualLength = event.target.value === "" ? null : Number(event.target.value);
            })} className="mt-1 h-7 w-full rounded border border-[#c5d0db] px-1" />
          </label>
        ) : null}
        {condition.grid ? (
          <div className="grid grid-cols-2 gap-1">
            <label>Offset X
              <input type="number" value={object.gridOffset.x} onChange={(event) => updateBid(bid.id, (next) => {
                const target = next.objects.find((item) => item.id === object.id);
                if (target) target.gridOffset.x = Number(event.target.value) || 0;
              })} className="h-7 w-full rounded border border-[#c5d0db] px-1" />
            </label>
            <label>Offset Y
              <input type="number" value={object.gridOffset.y} onChange={(event) => updateBid(bid.id, (next) => {
                const target = next.objects.find((item) => item.id === object.id);
                if (target) target.gridOffset.y = Number(event.target.value) || 0;
              })} className="h-7 w-full rounded border border-[#c5d0db] px-1" />
            </label>
            <label className="col-span-2">Rotation
              <input type="number" value={object.gridRotation} onChange={(event) => updateBid(bid.id, (next) => {
                const target = next.objects.find((item) => item.id === object.id);
                if (target) target.gridRotation = Number(event.target.value) || 0;
              })} className="h-7 w-full rounded border border-[#c5d0db] px-1" />
            </label>
          </div>
        ) : null}
        <button type="button" className="inline-flex items-center gap-1 text-[#9f1239]" onClick={onDelete}><Icon name="trash" className="h-3.5 w-3.5" /> Delete</button>
      </div>
    );
  }
  if (selection.kind === "annotation") {
    const annotation = bid.annotations.find((item) => item.id === selection.id);
    if (!annotation) return null;
    return (
      <div className="space-y-2">
        <p className="font-semibold capitalize">{annotation.kind}</p>
        <textarea value={annotation.text} onChange={(event) => updateBid(bid.id, (next) => {
          const target = next.annotations.find((item) => item.id === annotation.id);
          if (target) target.text = event.target.value;
        })} className="min-h-16 w-full rounded border border-[#c5d0db] p-1" />
        {annotation.kind === "hotlink" ? (
          <label className="block">Target sheet
            <select value={annotation.targetPageId} onChange={(event) => updateBid(bid.id, (next) => {
              const target = next.annotations.find((item) => item.id === annotation.id);
              if (target) target.targetPageId = event.target.value;
            })} className="mt-1 h-7 w-full rounded border border-[#c5d0db] bg-white px-1">
              {bid.pages.map((page) => <option key={page.id} value={page.id}>{page.sheet || page.name}</option>)}
            </select>
            <button type="button" className="mt-1 text-[#1e4d7b]" onClick={() => annotation.targetPageId && onPage(annotation.targetPageId)}>Open link</button>
          </label>
        ) : null}
        <button type="button" className="inline-flex items-center gap-1 text-[#9f1239]" onClick={onDelete}><Icon name="trash" className="h-3.5 w-3.5" /> Delete</button>
      </div>
    );
  }
  if (selection.kind === "comment") {
    const comment = bid.comments.find((item) => item.id === selection.id);
    if (!comment) return null;
    return (
      <div className="space-y-2">
        <p className="font-semibold">{comment.author}</p>
        <textarea value={comment.text} onChange={(event) => updateBid(bid.id, (next) => {
          const target = next.comments.find((item) => item.id === comment.id);
          if (target) target.text = event.target.value;
        })} className="min-h-16 w-full rounded border border-[#c5d0db] p-1" />
        {comment.replies.map((reply) => (
          <p key={reply.id} className="text-[#5c6f82]">{reply.author}: {reply.text}</p>
        ))}
        <button type="button" className="text-[#1e4d7b]" onClick={() => {
          const text = window.prompt("Reply");
          if (!text) return;
          updateBid(bid.id, (next) => {
            const target = next.comments.find((item) => item.id === comment.id);
            target?.replies.push({ id: newId(), author: bid.estimator || "Estimator", text, createdAt: new Date().toISOString() });
          });
        }}>Reply</button>
        <button type="button" className="inline-flex items-center gap-1 text-[#9f1239]" onClick={onDelete}><Icon name="trash" className="h-3.5 w-3.5" /> Delete</button>
      </div>
    );
  }
  if (selection.kind === "marker") {
    const group = bid.typicalGroups.find((item) => item.id === selection.groupId);
    const marker = group?.markers.find((item) => item.id === selection.id);
    if (!group || !marker) return null;
    return (
      <div className="space-y-2">
        <p className="font-semibold">{group.name}</p>
        <label className="block">Times this marker occurs
          <input type="number" min={1} value={marker.count || 1} onChange={(event) => updateBid(bid.id, (next) => {
            const target = next.typicalGroups.find((item) => item.id === group.id)?.markers.find((item) => item.id === marker.id);
            if (target) target.count = Math.max(1, Number(event.target.value) || 1);
          })} className="mt-1 h-7 w-full rounded border border-[#c5d0db] px-1" />
        </label>
        <button type="button" className="inline-flex items-center gap-1 text-[#9f1239]" onClick={onDelete}><Icon name="trash" className="h-3.5 w-3.5" /> Delete</button>
      </div>
    );
  }
  return <button type="button" className="inline-flex items-center gap-1 text-[#9f1239]" onClick={onDelete}><Icon name="trash" className="h-3.5 w-3.5" /> Delete</button>;
}

function subscribeDockWide(onChange: () => void) {
  const query = window.matchMedia("(min-width: 1280px)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function dockWideSnapshot() {
  return window.matchMedia("(min-width: 1280px)").matches;
}

async function renderSheetJpeg(pdfBytes: Uint8Array, pageIndex: number): Promise<string> {
  const pdfjs = (await import("pdfjs-dist")) as unknown as {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument: (src: { data: Uint8Array }) => { promise: Promise<{
      getPage: (n: number) => Promise<{
        getViewport: (p: { scale: number }) => { width: number; height: number };
        render: (params: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> };
      }>;
      destroy: () => void;
    }> };
  };
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const payload = new Uint8Array(pdfBytes.byteLength);
  payload.set(pdfBytes);
  const doc = await pdfjs.getDocument({ data: payload }).promise;
  try {
    const pdfPage = await doc.getPage(pageIndex);
    const base = pdfPage.getViewport({ scale: 1 });
    const scale = Math.min(1.8, 1400 / Math.max(base.width, base.height));
    const viewport = pdfPage.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not draw the sheet");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await pdfPage.render({ canvasContext: context, viewport }).promise;
    const url = canvas.toDataURL("image/jpeg", 0.72);
    const image = url.split(",")[1] ?? "";
    if (image.length < 1000) throw new Error("This sheet did not render");
    return image;
  } finally {
    doc.destroy();
  }
}

async function renderEstimateTiles(pdfBytes: Uint8Array, pageIndex: number): Promise<string[]> {
  const pdfjs = (await import("pdfjs-dist")) as unknown as {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument: (src: { data: Uint8Array }) => { promise: Promise<{
      getPage: (n: number) => Promise<{
        getViewport: (p: { scale: number }) => { width: number; height: number; transform: number[] };
        render: (params: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number; transform: number[] }; transform?: number[] }) => { promise: Promise<void> };
      }>;
      destroy: () => void;
    }> };
  };
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const payload = new Uint8Array(pdfBytes.byteLength);
  payload.set(pdfBytes);
  const doc = await pdfjs.getDocument({ data: payload }).promise;
  try {
    const pdfPage = await doc.getPage(pageIndex);
    const base = pdfPage.getViewport({ scale: 1 });
    const columns = 4;
    const rows = 3;
    const overlap = 0.16;
    const span = (total: number, count: number) => total / (1 + (count - 1) * (1 - overlap));
    const tileW = span(base.width, columns);
    const tileH = span(base.height, rows);
    const scale = Math.min(2.4, 1500 / Math.max(tileW, tileH));
    const pixelW = Math.max(1, Math.round(tileW * scale));
    const pixelH = Math.max(1, Math.round(tileH * scale));
    const stepX = tileW * (1 - overlap) * scale;
    const stepY = tileH * (1 - overlap) * scale;
    const full = pdfPage.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = pixelW;
    canvas.height = pixelH;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not draw the sheet");
    const images: string[] = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const originX = Math.min(column * stepX, Math.max(0, full.width - pixelW));
        const originY = Math.min(row * stepY, Math.max(0, full.height - pixelH));
        context.setTransform(1, 0, 0, 1, 0, 0);
        await pdfPage.render({
          canvasContext: context,
          viewport: full,
          transform: [1, 0, 0, 1, -originX, -originY],
        }).promise;
        const image = (canvas.toDataURL("image/jpeg", 0.86).split(",")[1] ?? "");
        if (image.length < 1000) throw new Error("This sheet did not render");
        images.push(image);
      }
    }
    return images;
  } finally {
    doc.destroy();
  }
}

function styleLabel(style: Condition["style"]): string {
  if (style === "linear") return "Linear";
  if (style === "area") return "Area";
  if (style === "count") return "Count";
  return "Attachment";
}

function clamp(zoom: number): number {
  return Math.min(4, Math.max(0.05, zoom));
}

type EstimateJobView = {
  id: string;
  bidId: string;
  pageId: string;
  pageLabel: string;
  status: "running" | "ready" | "failed" | "dismissed";
  error: string;
  result: EstimateView | null;
  createdAt?: string;
};

type EstimateView = {
  pageLabel: string;
  name: string;
  customPrompt?: string;
  skipped: { label: string; reason: string }[];
  price: {
    group: string;
    copies: number;
    lines: { code: string; name: string; detail: string; widthIn: number; heightIn?: number; depthIn?: number; qty: number; euroEach: number; evidence: string }[];
    unmatched: { code: string; widthIn: number; qty: number; reason: string }[];
    volumeM3: number;
    euro: number;
    markedUpUsd: number;
    transportUsd: number;
    proposalUsd: number;
    installedUsd: number;
    shopDrawingsUsd: number;
    fieldMeasurementsUsd: number;
    samplesUsd: number;
    materialsUsd: number;
    fabricationUsd: number;
    distributionUsd: number;
    installationUsd: number;
    punchListUsd: number;
  };
};

function estimateWhen(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function cabinetSize(line: EstimateView["price"]["lines"][number]): string {
  const parts = [`${line.widthIn}" W`];
  if (line.heightIn) parts.push(`${line.heightIn}" H`);
  if (line.depthIn) parts.push(`${line.depthIn}" D`);
  return parts.join(" × ");
}

function EstimateHistoryModal({ jobs, loaded, error, onClose, onOpen, onRun }: {
  jobs: EstimateJobView[];
  loaded: boolean;
  error: boolean;
  onClose: () => void;
  onOpen: (job: EstimateJobView) => void;
  onRun: () => void;
}) {
  const empty = error ? "The saved estimates could not be loaded. Close this and open Estimates again." : loaded ? "No estimates for this bid yet." : "Loading saved estimates…";
  return (
    <Modal title="Estimates" subtitle="Saved for this bid, newest first." onClose={onClose} footer={
      <button type="button" className="w-full rounded-md bg-[#17324d] px-3 py-2 text-sm font-semibold text-white sm:w-auto" onClick={onRun}>Run on this page</button>
    }>
      {jobs.length === 0 ? <p className="text-sm text-[#5c6f82]">{empty}</p> : (
        <ul className="space-y-2">
          {jobs.map((job) => {
            const ready = job.status === "ready" && job.result;
            const proposal = job.result ? money(job.result.price.proposalUsd, "USD") : "";
            return (
              <li key={job.id}>
                <button
                  type="button"
                  disabled={!ready}
                  onClick={() => ready && onOpen(job)}
                  className="w-full rounded-xl border border-[#e1e7ee] bg-white p-3 text-left enabled:hover:border-[#17324d] enabled:hover:bg-[#f4f7fa] disabled:cursor-default"
                >
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="min-w-0 font-semibold text-[#17324d] break-words">{job.pageLabel || job.result?.name || "Page"}</span>
                    <span className="text-xs text-[#5c6f82]">{estimateWhen(job.createdAt)}</span>
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#334155]">
                    <span className={job.status === "failed" ? "font-semibold text-[#9f1239]" : "font-semibold text-[#1e4d7b]"}>{job.status === "running" ? "Working" : job.status === "ready" ? "Ready" : "Failed"}</span>
                    {job.result ? <span>Group {job.result.price.group}</span> : null}
                    {job.result ? <span>{job.result.price.copies} {job.result.price.copies === 1 ? "kitchen" : "kitchens"}</span> : null}
                    {proposal ? <span className="font-semibold tabular-nums">{proposal}</span> : null}
                  </span>
                  {job.status === "failed" && job.error ? <span className="mt-1 block text-xs text-[#9f1239] break-words">{job.error}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

function EstimateResultModal({ bidName, result, when, onClose, onAgain, onHistory }: { bidName: string; result: EstimateView; when?: string; onClose: () => void; onAgain: () => void; onHistory: () => void }) {
  const [exporting, setExporting] = useState(false);
  const price = result.price;
  const group = PRICE_GROUPS.find((item) => item.id === price.group)?.label ?? `Group ${price.group}`;
  const kitchens = `${price.copies} ${price.copies === 1 ? "kitchen" : "kitchens"}`;
  const perKitchen = [
    ["Catalog euro, after 6%", money(price.euro, "EUR")],
    ["Marked-up cabinet price", money(price.markedUpUsd, "USD")],
    ["Shipping share", money(price.transportUsd, "USD")],
    ["Shop drawings", money(price.shopDrawingsUsd, "USD")],
    ["Field measurements", money(price.fieldMeasurementsUsd, "USD")],
    ["Samples", money(price.samplesUsd, "USD")],
    ["Materials in hand", money(price.materialsUsd, "USD")],
    ["Fabrication", money(price.fabricationUsd, "USD")],
    ["Distribution", money(price.distributionUsd, "USD")],
    ["Installation", money(price.installationUsd, "USD")],
    ["Punch list", money(price.punchListUsd, "USD")],
  ];
  async function exportEstimatePdf() {
    if (exporting) return;
    setExporting(true);
    try {
      await downloadTakeoffEstimatePdf({
        bidName,
        pageLabel: result.pageLabel,
        name: result.name,
        when: when || "",
        customPrompt: result.customPrompt,
        groupLabel: group,
        copies: price.copies,
        volumeM3: price.volumeM3,
        euro: price.euro,
        markedUpUsd: price.markedUpUsd,
        transportUsd: price.transportUsd,
        proposalUsd: price.proposalUsd,
        installedUsd: price.installedUsd,
        shopDrawingsUsd: price.shopDrawingsUsd,
        fieldMeasurementsUsd: price.fieldMeasurementsUsd,
        samplesUsd: price.samplesUsd,
        materialsUsd: price.materialsUsd,
        fabricationUsd: price.fabricationUsd,
        distributionUsd: price.distributionUsd,
        installationUsd: price.installationUsd,
        punchListUsd: price.punchListUsd,
        lines: price.lines,
        unmatched: price.unmatched,
        skipped: result.skipped,
      });
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === "AbortError";
      toast.error(timedOut ? "The PDF took too long. Try again." : error instanceof Error ? error.message : "The PDF could not be prepared");
    } finally {
      setExporting(false);
    }
  }
  return (
    <Modal title={result.name || result.pageLabel || "Estimate"} subtitle={[result.pageLabel, when].filter(Boolean).join(" · ")} onClose={onClose} wide footer={
      <>
        <button type="button" className="w-full rounded-md border border-[#c5d0db] px-3 py-2 text-sm font-semibold text-[#17324d] sm:w-auto" onClick={onHistory}>Previous estimates</button>
        <button type="button" className="w-full rounded-md border border-[#17324d] px-3 py-2 text-sm font-semibold text-[#17324d] disabled:opacity-50 sm:w-auto" disabled={exporting} onClick={() => void exportEstimatePdf()}>{exporting ? "Preparing PDF…" : "Open PDF"}</button>
        <button type="button" className="w-full rounded-md bg-[#17324d] px-3 py-2 text-sm font-semibold text-white sm:w-auto" onClick={onAgain}>Run this page</button>
      </>
    }>
      <div className="space-y-4 text-sm text-[#17324d]">
        <p className="text-xs leading-5 text-[#5c6f82] break-words">{group}</p>
        {result.customPrompt ? <p className="rounded-lg bg-[#f4f7fa] px-3 py-2 text-xs leading-5 text-[#334155] break-words">Your instructions: {result.customPrompt}</p> : null}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl bg-[#17324d] px-3 py-3 text-white">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-white/70">Proposal</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{money(price.proposalUsd, "USD")}</p>
            <p className="mt-1 text-[11px] leading-4 text-white/70">Cabinets plus shipping for {kitchens}</p>
          </div>
          <div className="rounded-xl border border-[#17324d] px-3 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6f82]">With installation</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{money(price.installedUsd, "USD")}</p>
            <p className="mt-1 text-[11px] leading-4 text-[#5c6f82]">Adds distribution, installation, and punch list</p>
          </div>
        </div>
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6f82]">Cabinets on this page</h3>
          {price.lines.length === 0 ? <p className="mt-2 text-sm text-[#5c6f82]">No cabinet on this page matched the catalog.</p> : (
            <>
              <ul className="mt-2 space-y-2 sm:hidden">
                {price.lines.map((line, index) => (
                  <li key={`${line.code}-${line.widthIn}-${index}`} className="rounded-lg border border-[#e1e7ee] p-3">
                    <p className="font-semibold">{line.qty} × {line.code} <span className="font-normal text-[#334155]">{line.name}</span></p>
                    <p className="mt-1 text-xs leading-5 text-[#334155]">{cabinetSize(line)}{line.detail ? ` · ${line.detail}` : ""}</p>
                    <p className="mt-1 text-xs text-[#5c6f82]">{line.evidence || "No printed dimension noted"} · {money(line.euroEach, "EUR")} catalog</p>
                  </li>
                ))}
              </ul>
              <div className="mt-2 hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[36rem] text-left text-xs">
                  <thead className="text-[11px] uppercase tracking-wide text-[#5c6f82]">
                    <tr className="border-b border-[#e1e7ee]">
                      <th className="py-2 pr-3 font-semibold">Qty</th>
                      <th className="py-2 pr-3 font-semibold">Code</th>
                      <th className="py-2 pr-3 font-semibold">Size</th>
                      <th className="py-2 pr-3 font-semibold">Cabinet</th>
                      <th className="py-2 pr-3 font-semibold">Read</th>
                      <th className="py-2 text-right font-semibold">Catalog</th>
                    </tr>
                  </thead>
                  <tbody>
                    {price.lines.map((line, index) => (
                      <tr key={`${line.code}-${line.widthIn}-${index}`} className="border-b border-[#eef2f6] align-top">
                        <td className="py-2 pr-3 tabular-nums">{line.qty}</td>
                        <td className="py-2 pr-3 font-semibold">{line.code}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{cabinetSize(line)}</td>
                        <td className="py-2 pr-3">{line.name}{line.detail ? ` · ${line.detail}` : ""}</td>
                        <td className="py-2 pr-3 text-[#5c6f82]">{line.evidence || "—"}</td>
                        <td className="py-2 text-right tabular-nums">{money(line.euroEach, "EUR")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
        {price.unmatched.length || result.skipped.length ? (
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#9a3412]">Not priced</h3>
            <ul className="mt-2 space-y-1 text-xs leading-5 text-[#9a3412]">
              {price.unmatched.map((line, index) => <li key={`u-${index}`} className="break-words">{line.qty} × {line.code} {line.widthIn}&quot; wide. {line.reason}</li>)}
              {result.skipped.map((line, index) => <li key={`s-${index}`} className="break-words">{line.label}. {line.reason}</li>)}
            </ul>
          </section>
        ) : null}
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6f82]">One kitchen · {price.volumeM3.toFixed(3)} m³</h3>
          <dl className="mt-1">
            {perKitchen.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 border-t border-[#eef2f6] py-1.5 text-xs">
                <dt className="min-w-0 text-[#334155]">{label}</dt>
                <dd className="shrink-0 tabular-nums font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {price.copies > 1 ? <p className="mt-2 text-[11px] leading-4 text-[#5c6f82]">These amounts are for one kitchen. The proposal and the installed total above are for {kitchens}.</p> : null}
        </section>
      </div>
    </Modal>
  );
}
