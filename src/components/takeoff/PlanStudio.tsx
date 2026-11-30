"use client";

import { MarkupsSheet } from "@/components/takeoff/MarkupsSheet";
import { MarkupGraphics } from "@/components/takeoff/MarkupGraphics";
import { SignaturePad } from "@/components/takeoff/SignaturePad";
import { BLANK_TEMPLATES } from "@/components/estimate/TemplatePicker";
import type { EstimateRequest } from "@/lib/types";
import { takeoffToEstimate, type LengthRole } from "@/takeoff/estimate-bridge";
import { captionFor, formatMeasure, takeoffCsv, totalRows } from "@/takeoff/format";
import {
  calibrationScale,
  distance,
  minPointsFor,
  presetScale,
  SCALE_PRESETS,
  topHit,
  translatePoints,
} from "@/takeoff/geometry";
import {
  downloadBytes,
  downloadText,
  fileKey,
  loadStoredTakeoff,
  parseTakeoffFile,
  scalesFromFile,
  serializeTakeoff,
  storeTakeoff,
} from "@/takeoff/session";
import type { LengthUnit, Markup, MarkupKind, PageSize, Point, Tool } from "@/takeoff/types";
import { COLORS, defaultLabel, LENGTH_UNITS, MARKUP_STATUSES, REVIEW_STAMPS } from "@/takeoff/types";
import { usePlanStore } from "@/takeoff/use-plan-store";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

type PdfViewport = {
  width: number;
  height: number;
  convertToPdfPoint: (x: number, y: number) => number[];
};

type PdfPageProxy = {
  getViewport: (params: { scale: number }) => PdfViewport;
  render: (params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfViewport;
  }) => { promise: Promise<void>; cancel: () => void };
};

type PdfDoc = {
  numPages: number;
  getPage: (page: number) => Promise<PdfPageProxy>;
  destroy: () => void;
};

type Draft = { kind: MarkupKind; page: number; points: Point[] };
type Drag =
  | { kind: "pan"; x: number; y: number; left: number; top: number }
  | { kind: "move" | "vertex"; id: string; index: number; start: Point; origin: Point[] };

const TOOLS: { id: Tool; label: string; shortcut?: string; group: "view" | "mark" | "stamp" | "measure" }[] = [
  { id: "select", label: "Select", shortcut: "V", group: "view" },
  { id: "pan", label: "Pan", shortcut: "H", group: "view" },
  { id: "ink", label: "Pen", shortcut: "P", group: "mark" },
  { id: "line", label: "Line", group: "mark" },
  { id: "arrow", label: "Arrow", group: "mark" },
  { id: "rect", label: "Box", shortcut: "R", group: "mark" },
  { id: "ellipse", label: "Oval", group: "mark" },
  { id: "cloud", label: "Cloud", group: "mark" },
  { id: "highlight", label: "Highlight", group: "mark" },
  { id: "text", label: "Text", shortcut: "T", group: "mark" },
  { id: "callout", label: "Callout", group: "mark" },
  { id: "date", label: "Date", shortcut: "D", group: "stamp" },
  { id: "name", label: "Name", shortcut: "N", group: "stamp" },
  { id: "signature", label: "Sign", shortcut: "S", group: "stamp" },
  { id: "calibrate", label: "Calibrate", shortcut: "K", group: "measure" },
  { id: "length", label: "Length", shortcut: "L", group: "measure" },
  { id: "polylength", label: "Multi-length", group: "measure" },
  { id: "perimeter", label: "Perim.", group: "measure" },
  { id: "area", label: "Area", shortcut: "A", group: "measure" },
  { id: "count", label: "Count", shortcut: "C", group: "measure" },
];

const DRAG_TOOLS = new Set<Tool>([
  "select",
  "pan",
  "ink",
  "line",
  "arrow",
  "rect",
  "ellipse",
  "cloud",
  "highlight",
  "callout",
]);

const SHORTCUTS: Record<string, Tool> = Object.fromEntries(
  TOOLS.filter((tool) => tool.shortcut).map((tool) => [tool.shortcut!.toLowerCase(), tool.id]),
);

function clampZoom(zoom: number): number {
  return Math.min(5, Math.max(0.2, zoom));
}

export function PlanStudio({
  onCreateEstimate,
}: {
  onCreateEstimate: (request: EstimateRequest) => void | Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pdfRef = useRef<PdfDoc | null>(null);
  const bytesRef = useRef<Uint8Array | null>(null);
  const openSeq = useRef(0);
  const pageRef = useRef(1);
  const zoomRef = useRef(1);
  const draftRef = useRef<Draft | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const drawingRef = useRef(false);
  const previewRef = useRef<{ id: string; points: Point[] } | null>(null);
  const spaceRef = useRef(false);
  const fittedKey = useRef("");
  const authorRef = useRef("");
  const signatureRef = useRef<Point[][]>([]);
  const stampPhraseRef = useRef<string | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const signatureSaveTimer = useRef(0);

  const [fileName, setFileName] = useState("");
  const [storageKey, setStorageKey] = useState("");
  const [pageSizes, setPageSizes] = useState<PageSize[]>([]);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [preview, setPreview] = useState<{ id: string; points: Point[] } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [pendingText, setPendingText] = useState<{
    kind: "text" | "callout";
    points: Point[];
    value: string;
  } | null>(null);
  const [calibrate, setCalibrate] = useState<{
    page: number;
    points: Point[];
    distance: string;
    unit: LengthUnit;
  } | null>(null);
  const [priceListId, setPriceListId] = useState("scenika-2023-10");
  const [lengthRole, setLengthRole] = useState<LengthRole>("shelf");
  const [layerName, setLayerName] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [docToken, setDocToken] = useState(0);
  const [panel, setPanel] = useState<"properties" | "markups" | "measure">("properties");
  const [listOpen, setListOpen] = useState(true);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const wantComment = useRef(false);
  const [commentNonce, setCommentNonce] = useState(0);
  const [authorName, setAuthorName] = useState("");
  const [signatureStrokes, setSignatureStrokes] = useState<Point[][]>([]);
  const [stampPhrase, setStampPhrase] = useState<string | null>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const nameHistory = useRef(true);

  const tool = usePlanStore((state) => state.tool);
  const color = usePlanStore((state) => state.color);
  const strokeWidth = usePlanStore((state) => state.strokeWidth);
  const label = usePlanStore((state) => state.label);
  const layer = usePlanStore((state) => state.layer);
  const layers = usePlanStore((state) => state.layers);
  const hiddenLayers = usePlanStore((state) => state.hiddenLayers);
  const markups = usePlanStore((state) => state.markups);
  const scales = usePlanStore((state) => state.scales);
  const selectedId = usePlanStore((state) => state.selectedId);

  useEffect(() => {
    if (selectedId) setPanel("properties");
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId || !wantComment.current) return;
    wantComment.current = false;
    const frame = requestAnimationFrame(() => commentRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [selectedId, panel, commentNonce]);

  useEffect(() => {
    pageRef.current = page;
    zoomRef.current = zoom;
  }, [page, zoom]);

  const updateDraft = useCallback((next: Draft | null) => {
    draftRef.current = next;
    setDraft(next);
    if (!next) setCursor(null);
  }, []);

  const commit = useCallback((kind: MarkupKind, points: Point[], text?: string) => {
    const store = usePlanStore.getState();
    const author = authorRef.current.trim();
    const visible = text?.trim() || (kind === "signature" ? author : "");
    store.commitMarkup({
      id: crypto.randomUUID(),
      page: pageRef.current,
      kind,
      points,
      color: store.color,
      strokeWidth: store.strokeWidth,
      text,
      label: store.label.trim() || visible || defaultLabel(kind),
      layer: store.layer,
      author: author || undefined,
      createdAt: new Date().toISOString(),
    });
    store.setTool("select");
  }, []);

  const fitWidth = useCallback((size?: PageSize) => {
    const scroller = scrollerRef.current;
    const current = size ?? pageSizes[pageRef.current - 1];
    if (!scroller || !current) return;
    setZoom(clampZoom((scroller.clientWidth - 48) / current.width));
  }, [pageSizes]);

  const openBytes = useCallback(async (bytes: Uint8Array, name: string, key: string) => {
    setBusy(true);
    setError(null);
    updateDraft(null);
    setCalibrate(null);
    setPendingText(null);
    const seq = ++openSeq.current;
    try {
      const pdfjs = (await import("pdfjs-dist")) as unknown as {
        GlobalWorkerOptions: { workerSrc: string };
        getDocument: (src: { data: Uint8Array }) => { promise: Promise<PdfDoc> };
      };
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const payload = new Uint8Array(bytes.byteLength);
      payload.set(bytes);
      const doc = await pdfjs.getDocument({ data: payload }).promise;
      if (seq !== openSeq.current) {
        doc.destroy();
        return;
      }
      const sizes: PageSize[] = [];
      for (let index = 1; index <= doc.numPages; index++) {
        const pdfPage = await doc.getPage(index);
        const viewport = pdfPage.getViewport({ scale: 1 });
        sizes.push({ width: viewport.width, height: viewport.height });
      }
      pdfRef.current?.destroy();
      pdfRef.current = doc;
      const kept = new Uint8Array(bytes.byteLength);
      kept.set(bytes);
      bytesRef.current = kept;
      const stored = loadStoredTakeoff(key);
      if (stored) {
        usePlanStore.getState().loadSession(stored.markups, scalesFromFile(stored), stored.layers);
        toast.success("Restored markups saved in this browser");
      } else {
        usePlanStore.getState().loadSession([], {}, ["Markups", "Takeoff"]);
      }
      fittedKey.current = "";
      setFileName(name);
      setStorageKey(key);
      setPageSizes(sizes);
      setPage(1);
      setDocToken((token) => token + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open that PDF");
    } finally {
      if (seq === openSeq.current) setBusy(false);
    }
  }, [updateDraft]);

  useEffect(() => {
    if (!storageKey || !pageSizes[0] || fittedKey.current === storageKey) return;
    fittedKey.current = storageKey;
    const size = pageSizes[0];
    const frame = requestAnimationFrame(() => fitWidth(size));
    return () => cancelAnimationFrame(frame);
  }, [storageKey, pageSizes, fitWidth]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const doc = pdfRef.current;
    const size = pageSizes[page - 1];
    if (!canvas || !doc || !size || !fileName) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;
        const dpr = window.devicePixelRatio || 1;
        const viewport = pdfPage.getViewport({ scale: zoom * dpr });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const context = canvas.getContext("2d");
        if (!context) return;
        const renderTask = pdfPage.render({ canvasContext: context, viewport });
        task = renderTask;
        if (cancelled) {
          renderTask.cancel();
          return;
        }
        await renderTask.promise;
      } catch (err) {
        const name = err && typeof err === "object" && "name" in err ? String(err.name) : "";
        if (!cancelled && name !== "RenderingCancelledException") {
          setError(err instanceof Error ? err.message : "Could not draw this page");
        }
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [fileName, page, pageSizes, zoom]);

  useEffect(() => {
    if (!storageKey || !fileName) return;
    const timer = window.setTimeout(() => {
      const state = usePlanStore.getState();
      storeTakeoff(storageKey, serializeTakeoff(fileName, state.markups, state.scales, state.layers));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [storageKey, fileName, markups, scales, layers]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
      setZoom((current) => clampZoom(current * factor));
    };
    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", onWheel);
  }, [fileName]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const storedName = localStorage.getItem("muretti-plan-author") ?? "";
        authorRef.current = storedName;
        setAuthorName(storedName);
        const raw = localStorage.getItem("muretti-plan-signature");
        if (!raw) return;
        const parsed = JSON.parse(raw) as Point[][];
        if (Array.isArray(parsed)) {
          signatureRef.current = parsed;
          setSignatureStrokes(parsed);
        }
      } catch {
        // A damaged saved signature should not block the studio.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const cancelGesture = useCallback(() => {
    drawingRef.current = false;
    dragRef.current = null;
    previewRef.current = null;
    setPreview(null);
    updateDraft(null);
    setCalibrate(null);
    setPendingText(null);
    const pointerId = pointerIdRef.current;
    pointerIdRef.current = null;
    if (pointerId != null) {
      try {
        svgRef.current?.releasePointerCapture(pointerId);
      } catch {
        // The pointer was already released.
      }
    }
  }, [updateDraft]);

  const finishOpen = useCallback(() => {
    const current = draftRef.current;
    if (current && current.points.length >= minPointsFor(current.kind)) {
      commit(current.kind, current.points);
    }
    cancelGesture();
  }, [cancelGesture, commit]);

  const armTool = useCallback((next: Tool) => {
    const current = draftRef.current;
    if (current && current.points.length >= minPointsFor(current.kind)) {
      commit(current.kind, current.points);
    }
    cancelGesture();
    stampPhraseRef.current = null;
    setStampPhrase(null);
    const store = usePlanStore.getState();
    store.select(null);
    store.setTool(next);
  }, [cancelGesture, commit]);

  const placeStamp = useCallback((phrase: string) => {
    armTool("text");
    stampPhraseRef.current = phrase;
    setStampPhrase(phrase);
  }, [armTool]);

  useEffect(() => {
    const current = draftRef.current;
    if (!current) return;
    const matches = tool === "polylength" ? current.kind === "length" : tool === current.kind;
    if (!matches) {
      drawingRef.current = false;
      updateDraft(null);
    }
  }, [tool, updateDraft]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
      if (event.key === "Escape") {
        cancelGesture();
        return;
      }
      if (typing) return;
      if (event.key === " " && target?.tagName !== "BUTTON") {
        event.preventDefault();
        if (!event.repeat) {
          spaceRef.current = true;
          setSpaceDown(true);
        }
        return;
      }
      const store = usePlanStore.getState();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        store.redo();
        return;
      }
      if (event.key === "Backspace" && draftRef.current) {
        event.preventDefault();
        const nextPoints = draftRef.current.points.slice(0, -1);
        updateDraft(nextPoints.length ? { ...draftRef.current, points: nextPoints } : null);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        store.deleteSelected();
        return;
      }
      if (event.key === "Enter" && draftRef.current) {
        const current = draftRef.current;
        if (current.points.length >= minPointsFor(current.kind)) {
          event.preventDefault();
          commit(current.kind, current.points);
          updateDraft(null);
        }
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const nextTool = SHORTCUTS[event.key.toLowerCase()];
        if (nextTool) {
          event.preventDefault();
          armTool(nextTool);
          return;
        }
      }
      if (event.key === "[" || event.key === "ArrowLeft") {
        event.preventDefault();
        setPage((current) => Math.max(1, current - 1));
      }
      if (event.key === "]" || event.key === "ArrowRight") {
        event.preventDefault();
        setPage((current) => Math.min(pageSizes.length || 1, current + 1));
      }
      if (event.key === "+" || event.key === "=") setZoom((current) => clampZoom(current * 1.1));
      if (event.key === "-" || event.key === "_") setZoom((current) => clampZoom(current / 1.1));
      if (event.key === "0") fitWidth();
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.key === " ") {
        spaceRef.current = false;
        setSpaceDown(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [armTool, cancelGesture, commit, fitWidth, pageSizes.length, updateDraft]);

  useEffect(() => {
    if (pendingText) noteRef.current?.focus();
  }, [pendingText]);

  useEffect(() => {
    nameHistory.current = true;
    if (!selectedId || pendingText || pointerIdRef.current != null) return;
    nameInputRef.current?.focus();
    nameInputRef.current?.select();
  }, [pendingText, selectedId]);

  async function openFile(file: File) {
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setError("Open a PDF plan.");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    await openBytes(bytes, file.name, fileKey(file.name, file.size, file.lastModified));
  }

  async function openSample() {
    setError(null);
    try {
      const response = await fetch("/samples/sample-closet-plan.pdf");
      if (!response.ok) throw new Error("Sample plan is missing");
      const bytes = new Uint8Array(await response.arrayBuffer());
      await openBytes(bytes, "sample-closet-plan.pdf", fileKey("sample-closet-plan.pdf", bytes.byteLength, 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the sample");
      setBusy(false);
    }
  }

  function eventPoint(event: { clientX: number; clientY: number }): Point | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  }

  function focusSelectedName() {
    requestAnimationFrame(() => {
      if (noteRef.current && document.activeElement === noteRef.current) return;
      const input = nameInputRef.current;
      if (!input) return;
      input.focus();
      input.select();
    });
  }

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (event.button === 2 || pendingText) return;
    const point = eventPoint(event);
    if (!point) return;
    pointerIdRef.current = event.pointerId;
    const store = usePlanStore.getState();
    const active: Tool = event.button === 1 || spaceRef.current ? "pan" : store.tool;
    if (!spaceRef.current && event.button !== 1) {
      const open = draftRef.current;
      const matches =
        !!open && (active === open.kind || (active === "polylength" && open.kind === "length"));
      if (open && !matches) {
        if (open.points.length >= minPointsFor(open.kind)) commit(open.kind, open.points);
        updateDraft(null);
      }
    }
    if (DRAG_TOOLS.has(active)) {
      try {
        svgRef.current?.setPointerCapture(event.pointerId);
      } catch {
        // A pointer that is already gone can still place a point.
      }
    }

    if (active === "pan") {
      dragRef.current = {
        kind: "pan",
        x: event.clientX,
        y: event.clientY,
        left: scrollerRef.current?.scrollLeft ?? 0,
        top: scrollerRef.current?.scrollTop ?? 0,
      };
      return;
    }

    if (active !== "calibrate" && !draftRef.current) {
      const hit = topHit(
        store.markups.filter((markup) => !store.hiddenLayers.includes(markup.layer)),
        pageRef.current,
        point,
        10 / zoomRef.current,
      );
      if (hit) {
        stampPhraseRef.current = null;
        setStampPhrase(null);
        store.select(hit.markup.id);
        store.setTool("select");
        const moveWhole =
          hit.markup.kind === "text" ||
          hit.markup.kind === "date" ||
          hit.markup.kind === "name" ||
          hit.markup.kind === "signature" ||
          hit.markup.kind === "count" ||
          typeof hit.hit !== "number";
        dragRef.current = {
          kind: moveWhole ? "move" : "vertex",
          id: hit.markup.id,
          index: typeof hit.hit === "number" ? hit.hit : 0,
          start: point,
          origin: hit.markup.points.map((vertexPoint) => ({ ...vertexPoint })),
        };
        try {
          svgRef.current?.setPointerCapture(event.pointerId);
        } catch {
          // A pointer that is already gone can still move the markup.
        }
        return;
      }
      if (active === "select") {
        store.select(null);
        dragRef.current = null;
        return;
      }
    }

    if (active === "calibrate") {
      setCalibrate((current) => {
        const unit = store.scales[pageRef.current]?.unit ?? "ft";
        if (!current || current.page !== pageRef.current || current.points.length >= 2) {
          return { page: pageRef.current, points: [point], distance: "", unit };
        }
        return { page: pageRef.current, points: [...current.points, point], distance: "", unit };
      });
      return;
    }

    if (active === "text") {
      const phrase = stampPhraseRef.current;
      if (phrase) {
        stampPhraseRef.current = null;
        setStampPhrase(null);
        commit("text", [point], phrase);
        return;
      }
      setPendingText({ kind: "text", points: [point], value: store.label });
      return;
    }

    if (active === "date") {
      commit(
        "date",
        [point],
        new Date().toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        }),
      );
      return;
    }

    if (active === "name") {
      commit("name", [point], authorRef.current.trim() || "Name");
      return;
    }

    if (active === "signature") {
      if (signatureRef.current.length === 0) {
        toast.error("Draw your signature in the side panel, then click the sheet");
        return;
      }
      commit(
        "signature",
        [point, { x: point.x + 150, y: point.y + 48 }],
        JSON.stringify({ strokes: signatureRef.current }),
      );
      return;
    }

    if (active === "length" || active === "polylength") {
      const current = draftRef.current;
      const continuing = current?.kind === "length" && current.page === pageRef.current ? current.points : [];
      if (active === "length") {
        if (continuing.length === 1) {
          const points = [continuing[0], point];
          updateDraft(null);
          if (distance(points[0], points[1]) > 2) commit("length", points);
          return;
        }
        updateDraft({ kind: "length", page: pageRef.current, points: [point] });
        return;
      }
      updateDraft({ kind: "length", page: pageRef.current, points: [...continuing, point] });
      return;
    }

    if (active === "area" || active === "perimeter" || active === "count") {
      const current = draftRef.current;
      const base = current && current.kind === active && current.page === pageRef.current ? current.points : [];
      if (
        (active === "area" || active === "perimeter") &&
        base.length >= 3 &&
        distance(point, base[0]) <= 14 / zoomRef.current
      ) {
        updateDraft(null);
        commit(active, base);
        return;
      }
      updateDraft({ kind: active, page: pageRef.current, points: [...base, point] });
      return;
    }

    if (active === "select") return;

    drawingRef.current = true;
    updateDraft({
      kind: active,
      page: pageRef.current,
      points: active === "ink" ? [point] : [point, point],
    });
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    const point = eventPoint(event);
    if (!point) return;
    const active = spaceRef.current ? "pan" : usePlanStore.getState().tool;
    const currentDraft = draftRef.current;
    const tracking =
      currentDraft &&
      (active === currentDraft.kind || (active === "polylength" && currentDraft.kind === "length"));
    setCursor(tracking || drawingRef.current ? point : null);
    const drag = dragRef.current;
    if (drag?.kind === "pan") {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      scroller.scrollLeft = drag.left - (event.clientX - drag.x);
      scroller.scrollTop = drag.top - (event.clientY - drag.y);
      return;
    }
    if (drag?.kind === "move") {
      const next = {
        id: drag.id,
        points: translatePoints(drag.origin, point.x - drag.start.x, point.y - drag.start.y),
      };
      previewRef.current = next;
      setPreview(next);
      return;
    }
    if (drag?.kind === "vertex") {
      const next = {
        id: drag.id,
        points: drag.origin.map((vertex, index) => (index === drag.index ? point : vertex)),
      };
      previewRef.current = next;
      setPreview(next);
      return;
    }
    if (!tracking) return;
    if (drawingRef.current && currentDraft) {
      if (currentDraft.kind === "ink") {
        const last = currentDraft.points[currentDraft.points.length - 1];
        if (last && distance(last, point) < 0.75) return;
        updateDraft({ ...currentDraft, points: [...currentDraft.points, point] });
      } else if (currentDraft.points.length >= 1 && currentDraft.kind !== "length" && currentDraft.kind !== "area" && currentDraft.kind !== "perimeter" && currentDraft.kind !== "count") {
        updateDraft({ ...currentDraft, points: [currentDraft.points[0], point] });
      }
    }
  }

  function onPointerUp(event: React.PointerEvent<SVGSVGElement>) {
    pointerIdRef.current = null;
    try {
      svgRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Capture is already gone when the pointer was never held.
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.kind !== "pan") focusSelectedName();
    if (drag?.kind === "move" || drag?.kind === "vertex") {
      const next = previewRef.current;
      previewRef.current = null;
      setPreview(null);
      if (next && drag.origin.some((vertex, index) => distance(vertex, next.points[index]) > 0.5)) {
        usePlanStore.getState().patchMarkup(next.id, { points: next.points });
      }
      return;
    }
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const current = draftRef.current;
    updateDraft(null);
    if (!current || current.points.length < 2) return;
    if (current.kind !== "ink" && distance(current.points[0], current.points[current.points.length - 1]) < 2) return;
    if (current.kind === "callout") {
      setPendingText({ kind: "callout", points: current.points, value: usePlanStore.getState().label });
      return;
    }
    commit(current.kind, current.points);
  }

  function onDoubleClick(event: React.MouseEvent) {
    const current = draftRef.current;
    const toolNow = usePlanStore.getState().tool;
    if (
      current &&
      toolNow !== "length" &&
      current.kind !== "count" &&
      (current.kind === "length" || current.kind === "area" || current.kind === "perimeter")
    ) {
      event.preventDefault();
      const points = current.points.slice(0, -1);
      updateDraft(null);
      if (points.length >= minPointsFor(current.kind)) commit(current.kind, points);
      return;
    }
    const point = eventPoint(event);
    if (!point) return;
    const hit = topHit(usePlanStore.getState().markups, pageRef.current, point, 12 / zoomRef.current);
    if (!hit) return;
    event.preventDefault();
    wantComment.current = true;
    setCommentNonce((nonce) => nonce + 1);
    setPanel("properties");
    usePlanStore.getState().setTool("select");
    usePlanStore.getState().select(hit.markup.id);
  }

  function placeNote() {
    if (!pendingText) return;
    const text = pendingText.value.trim() || defaultLabel(pendingText.kind);
    commit(pendingText.kind, pendingText.points, text);
    setPendingText(null);
  }

  function applyCalibration() {
    if (!calibrate || calibrate.points.length < 2) return;
    const real = Number(calibrate.distance);
    const scale = calibrationScale(calibrate.points[0], calibrate.points[1], real, calibrate.unit);
    if (!scale) {
      toast.error("Enter a distance greater than zero");
      return;
    }
    usePlanStore.getState().setPageScale(calibrate.page, scale);
    setCalibrate(null);
    toast.success(`Page ${calibrate.page} scale: ${scale.source}`);
  }

  async function onExportPdf() {
    const bytes = bytesRef.current;
    const doc = pdfRef.current;
    if (!bytes || !doc) return;
    setBusy(true);
    try {
      const converters = [];
      for (let index = 1; index <= doc.numPages; index++) {
        const pdfPage = await doc.getPage(index);
        const viewport = pdfPage.getViewport({ scale: 1 });
        converters.push((point: Point) => {
          const [x, y] = viewport.convertToPdfPoint(point.x, point.y);
          return { x, y };
        });
      }
      const { exportMarkedPdf } = await import("@/takeoff/pdf-export");
      const state = usePlanStore.getState();
      const marked = await exportMarkedPdf({
        pdfBytes: bytes,
        markups: state.markups,
        scales: state.scales,
        converters,
        fileName: fileName || "plan.pdf",
      });
      downloadBytes((fileName || "plan").replace(/\.pdf$/i, "") + "-marked.pdf", marked, "application/pdf");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not write the PDF");
    } finally {
      setBusy(false);
    }
  }

  function onExportCsv() {
    const state = usePlanStore.getState();
    downloadText(
      (fileName || "plan").replace(/\.pdf$/i, "") + "-quantities.csv",
      takeoffCsv(state.markups, state.scales),
      "text/csv",
    );
  }

  function onExportJson() {
    const state = usePlanStore.getState();
    downloadText(
      (fileName || "plan").replace(/\.pdf$/i, "") + "-takeoff.json",
      JSON.stringify(serializeTakeoff(fileName, state.markups, state.scales, state.layers), null, 2),
      "application/json",
    );
  }

  async function onImportJson(file: File) {
    const parsed = parseTakeoffFile(await file.text());
    if (!parsed) {
      toast.error("That file is not a Muretti takeoff");
      return;
    }
    usePlanStore.getState().loadSession(parsed.markups, scalesFromFile(parsed), parsed.layers);
    toast.success("Takeoff loaded");
  }

  function createEstimate() {
    const state = usePlanStore.getState();
    const result = takeoffToEstimate({
      projectName: (fileName || "Plan takeoff").replace(/\.pdf$/i, ""),
      priceListId,
      markups: state.markups,
      scales: state.scales,
      lengthRole,
    });
    if (result.imported === 0) {
      toast.error("Measure a length or an area after the scale is set");
      return;
    }
    void onCreateEstimate(result.request);
    toast.success(`${result.imported} measured lines sent to the estimate`);
  }

  const pageSize = pageSizes[page - 1];
  const pageScale = scales[page];
  const selected = markups.find((markup) => markup.id === selectedId) ?? null;
  const totals = useMemo(() => totalRows(markups, scales), [markups, scales]);
  const pageMarkups = markups.filter((markup) => markup.page === page && !hiddenLayers.includes(markup.layer));
  const draftLive =
    draft && (tool === draft.kind || (tool === "polylength" && draft.kind === "length")) ? draft : null;
  const draftMarkup: Markup | null = draftLive
    ? {
        id: "draft",
        page: draftLive.page,
        kind: draftLive.kind,
        points: rubberPoints(draftLive, cursor),
        color,
        strokeWidth,
        label: label.trim() || defaultLabel(draftLive.kind),
        layer,
      }
    : null;
  const guide =
    calibrate && calibrate.page === page
      ? calibrate.points.length === 1 && cursor
        ? [...calibrate.points, cursor]
        : calibrate.points
      : null;
  const liveCaption = draftMarkup ? captionFor(draftMarkup, pageScale) : null;
  const cursorClass =
    spaceDown || tool === "pan" ? "cursor-grab" : tool === "select" ? "cursor-default" : "cursor-crosshair";

  return (
    <div
      className="flex h-[calc(100dvh-6.5rem)] min-h-[36rem] flex-col bg-[#3c434a]"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files?.[0];
        if (file) void openFile(file);
      }}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-white px-3 py-2">
        <button type="button" className="btn-primary px-3 py-2 text-xs" onClick={() => inputRef.current?.click()}>
          Open PDF
        </button>
        <button type="button" className="btn-secondary px-3 py-2 text-xs" data-testid="plan-sample" onClick={() => void openSample()}>
          Sample plan
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          data-testid="plan-open"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void openFile(file);
          }}
        />
        <span className="min-w-0 truncate text-sm font-medium" data-testid="plan-file">
          {fileName || "No plan open"}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button type="button" className="btn-secondary px-2 py-1.5 text-xs" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
            Prev
          </button>
          <span className="text-xs text-[var(--muted)]">{pageSizes.length ? `${page} / ${pageSizes.length}` : "—"}</span>
          <button type="button" className="btn-secondary px-2 py-1.5 text-xs" disabled={page >= pageSizes.length} onClick={() => setPage((current) => current + 1)}>
            Next
          </button>
          <button type="button" className="btn-secondary px-2 py-1.5 text-xs" onClick={() => setZoom((current) => clampZoom(current / 1.1))} disabled={!fileName}>
            −
          </button>
          <span className="w-12 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
          <button type="button" className="btn-secondary px-2 py-1.5 text-xs" onClick={() => setZoom((current) => clampZoom(current * 1.1))} disabled={!fileName}>
            +
          </button>
          <button type="button" className="btn-secondary px-2 py-1.5 text-xs" onClick={() => fitWidth()} disabled={!fileName}>
            Fit
          </button>
        </div>
      </div>

      {!fileName ? (
        <div className="flex flex-1 flex-col items-start justify-start gap-4 px-6 py-8 text-white sm:px-10">
          <div className="max-w-xl space-y-2">
            <h2 className="text-lg font-semibold">Plans</h2>
            <p className="text-sm leading-relaxed text-[#c5ced6]">
              Open a drawing, mark it up, set the scale, and measure lengths, areas, and counts.
              The PDF stays in this browser. Quantities export to a spreadsheet or a marked-up PDF,
              and measured lengths can start an estimate.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => inputRef.current?.click()}>
              Open a PDF
            </button>
            <button type="button" className="btn-secondary" onClick={() => void openSample()}>
              Try the sample closet plan
            </button>
          </div>
          {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
          {busy ? <p className="text-sm text-[#c5ced6]">Opening…</p> : null}
        </div>
      ) : (
        <>
        <MarkupBar
          tool={tool}
          color={color}
          onTool={armTool}
          onColor={(next) => usePlanStore.getState().setColor(next)}
        />
        <div className="flex min-h-0 flex-1 flex-col">
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[7.25rem_minmax(0,1fr)_20rem]">
          <PageRail
            doc={pdfRef.current}
            docToken={docToken}
            page={page}
            pageCount={pageSizes.length}
            onPick={setPage}
          />
          <div className="relative flex min-h-0 min-w-0 flex-col bg-[#4b535b]">
            {draft ? (
              <div className="absolute bottom-10 left-1/2 z-20 flex -translate-x-1/2 gap-2">
                <button
                  type="button"
                  className="btn-primary px-3 py-1.5 text-xs shadow"
                  disabled={draft.points.length < minPointsFor(draft.kind)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={finishOpen}
                >
                  Finish
                </button>
                <button
                  type="button"
                  className="btn-secondary px-3 py-1.5 text-xs shadow"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={cancelGesture}
                >
                  Cancel
                </button>
              </div>
            ) : null}
            <div ref={scrollerRef} className={`relative min-h-0 flex-1 overflow-auto ${cursorClass}`} data-testid="plan-viewport">
              {pageSize ? (
                <div className="relative mx-auto my-4 bg-white shadow-md" style={{ width: pageSize.width * zoom, height: pageSize.height * zoom }}>
                  <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
                  <svg
                    ref={svgRef}
                    className="absolute inset-0 h-full w-full touch-none"
                    width={pageSize.width * zoom}
                    height={pageSize.height * zoom}
                    viewBox={`0 0 ${pageSize.width} ${pageSize.height}`}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onPointerLeave={() => {
                      if (!draftRef.current && !drawingRef.current) setCursor(null);
                    }}
                    onDoubleClick={onDoubleClick}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      cancelGesture();
                    }}
                  >
                    <MarkupGraphics
                      markups={pageMarkups}
                      scales={scales}
                      draft={draftMarkup}
                      guide={guide}
                      selectedId={selectedId}
                      preview={preview}
                      zoom={zoom}
                    />
                  </svg>
                </div>
              ) : null}
            </div>
            <div className="border-t border-black/30 bg-[#2c333a] px-3 py-1.5 text-xs text-[#d5dde6]" data-testid="plan-status">
              {liveCaption ? <strong className="mr-2 text-white">{liveCaption}</strong> : null}
              {statusLine(tool, Boolean(pageScale), pendingText !== null, calibrate, draftLive, stampPhrase)}
              <button
                type="button"
                className="ml-2 text-white underline"
                onClick={() => armTool("calibrate")}
              >
                {pageScale ? `Scale: ${pageScale.source}` : "Scale not set"}
              </button>
              <button type="button" className="ml-3 underline" onClick={() => setListOpen((open) => !open)}>
                {listOpen ? "Hide Markups List" : "Markups List"}
              </button>
              {error ? <span className="ml-2 text-[var(--danger)]">{error}</span> : null}
              {busy ? <span className="ml-2">Working…</span> : null}
            </div>
          </div>
          <aside className="flex max-h-80 min-h-0 flex-col border-t border-[var(--border)] bg-white lg:max-h-none lg:border-t-0 lg:border-l">
            <div className="flex shrink-0 border-b border-[var(--border)]">
              {(
                [
                  ["properties", "Properties"],
                  ["markups", "Markups"],
                  ["measure", "Measure"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`flex-1 px-2 py-2 text-xs font-semibold ${
                    panel === id ? "border-b-2 border-[var(--primary)] text-[var(--foreground)]" : "text-[var(--muted)]"
                  }`}
                  onClick={() => setPanel(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            <div className={panel === "properties" ? "space-y-3" : "hidden"}>
            <ScaleControls page={page} pageCount={pageSizes.length} pageScaleSource={pageScale?.source} />
            {calibrate && calibrate.points.length >= 2 ? (
              <form
                className="space-y-2 rounded-lg border border-[var(--border)] p-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  applyCalibration();
                }}
              >
                <p className="text-xs font-semibold">Known distance</p>
                <div className="flex gap-2">
                  <input
                    className="field-control"
                    inputMode="decimal"
                    autoFocus
                    value={calibrate.distance}
                    onChange={(event) => setCalibrate({ ...calibrate, distance: event.target.value })}
                  />
                  <select
                    className="field-control w-20"
                    value={calibrate.unit}
                    onChange={(event) => setCalibrate({ ...calibrate, unit: event.target.value as LengthUnit })}
                  >
                    {LENGTH_UNITS.map((unit) => (
                      <option key={unit.id} value={unit.id}>{unit.label}</option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="btn-primary w-full py-2 text-xs">Set scale</button>
              </form>
            ) : null}
            {pendingText ? (
              <form
                className="space-y-2 rounded-lg border border-[var(--border)] p-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  placeNote();
                }}
              >
                <label className="field-label" htmlFor="plan-note">Note</label>
                <input
                  id="plan-note"
                  ref={noteRef}
                  className="field-control"
                  value={pendingText.value}
                  onChange={(event) => setPendingText({ ...pendingText, value: event.target.value })}
                />
                <button type="submit" className="btn-primary w-full py-2 text-xs">Place note</button>
              </form>
            ) : null}
            <div>
              <label className="field-label" htmlFor="plan-author">Your name</label>
              <input
                id="plan-author"
                className="field-control"
                placeholder="Stamped with the date and signature"
                value={authorName}
                onChange={(event) => {
                  authorRef.current = event.target.value;
                  setAuthorName(event.target.value);
                  try {
                    localStorage.setItem("muretti-plan-author", event.target.value);
                  } catch {
                    // Private browsing can refuse storage.
                  }
                }}
              />
              {tool === "signature" ? (
                <div className="mt-2 space-y-1">
                  <p className="field-label">Draw your signature</p>
                  <SignaturePad
                    strokes={signatureStrokes}
                    onChange={(strokes) => {
                      signatureRef.current = strokes;
                      setSignatureStrokes(strokes);
                      window.clearTimeout(signatureSaveTimer.current);
                      signatureSaveTimer.current = window.setTimeout(() => {
                        try {
                          localStorage.setItem("muretti-plan-signature", JSON.stringify(strokes));
                        } catch {
                          // Private browsing can refuse storage.
                        }
                      }, 150);
                    }}
                  />
                  <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                    Draw it once. Each click on the sheet stamps that signature with your name and today’s date.
                  </p>
                </div>
              ) : null}
            </div>
            <div>
              <p className="field-label">Review stamps</p>
              <div className="flex flex-wrap gap-1">
                {REVIEW_STAMPS.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${
                      stampPhrase === phrase
                        ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                        : "border-[var(--border)] hover:bg-[#eef2f6]"
                    }`}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      placeStamp(phrase);
                    }}
                    onClick={() => placeStamp(phrase)}
                  >
                    {phrase}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
                Pick one, then click the sheet. Date, Name, and Sign are on the toolbar.
              </p>
            </div>
            </div>
            <div className={panel === "properties" ? "space-y-3" : "hidden"}>
            <div>
              <label className="field-label" htmlFor="plan-label">Subject</label>
              <input
                id="plan-label"
                className="field-control"
                placeholder={defaultLabel(measurePlaceholder(tool))}
                value={label}
                onChange={(event) => usePlanStore.getState().setLabel(event.target.value)}
              />
            </div>
            </div>
            <div className={panel === "markups" ? "space-y-3" : "hidden"}>
            <LayerControls layerName={layerName} setLayerName={setLayerName} />
            </div>
            <div className={panel === "properties" ? "space-y-3" : "hidden"}>
            {selected ? (
              <div className="space-y-2 rounded-lg border border-[var(--border)] p-2">
                <p className="text-xs font-semibold">Selected {selected.kind}</p>
                <div className="flex flex-wrap gap-1">
                  {COLORS.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      aria-label={swatch}
                      className={`h-4 w-4 rounded-full border ${selected.color === swatch ? "ring-2 ring-[var(--primary)]" : "border-white"}`}
                      style={{ background: swatch }}
                      onClick={() => {
                        usePlanStore.getState().setColor(swatch);
                        usePlanStore.getState().patchMarkup(selected.id, { color: swatch });
                      }}
                    />
                  ))}
                </div>
                <label className="block text-xs text-[var(--muted)]">
                  Line width
                  <select
                    className="field-control mt-1"
                    value={selected.strokeWidth}
                    onChange={(event) => {
                      const width = Number(event.target.value);
                      usePlanStore.getState().setStrokeWidth(width);
                      usePlanStore.getState().patchMarkup(selected.id, { strokeWidth: width });
                    }}
                  >
                    {[1, 2, 3, 4, 6, 8].map((width) => (
                      <option key={width} value={width}>{width} pt</option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-[var(--muted)]">
                  Subject
                  <input
                    className="field-control mt-1"
                    value={selected.label}
                    onChange={(event) => {
                      usePlanStore.getState().patchMarkup(
                        selected.id,
                        { label: event.target.value || defaultLabel(selected.kind) },
                        nameHistory.current,
                      );
                      nameHistory.current = false;
                    }}
                  />
                </label>
                <label className="block text-xs text-[var(--muted)]">
                  Author
                  <input
                    className="field-control mt-1"
                    value={selected.author ?? ""}
                    onChange={(event) => {
                      const value = event.target.value;
                      authorRef.current = value;
                      setAuthorName(value);
                      usePlanStore.getState().patchMarkup(selected.id, { author: value || undefined }, nameHistory.current);
                      nameHistory.current = false;
                    }}
                  />
                </label>
                <label className="block text-xs text-[var(--muted)]">
                  Status
                  <select
                    className="field-control mt-1"
                    value={selected.status ?? ""}
                    onChange={(event) => {
                      const value = event.target.value;
                      usePlanStore.getState().patchMarkup(selected.id, {
                        status: value ? (value as (typeof MARKUP_STATUSES)[number]) : undefined,
                      });
                    }}
                  >
                    <option value="">None</option>
                    {MARKUP_STATUSES.map((status) => (
                      <option key={status} value={status}>{status}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-[var(--muted)]">
                  Comment
                  <textarea
                    ref={commentRef}
                    key={`${selected.id}-comment`}
                    className="field-control mt-1 min-h-16"
                    defaultValue={selected.comment ?? ""}
                    placeholder="Double-click a markup to write a comment"
                    onBlur={(event) => {
                      const value = event.target.value.trim();
                      if (value === (selected.comment ?? "")) return;
                      usePlanStore.getState().patchMarkup(selected.id, { comment: value || undefined });
                    }}
                  />
                </label>
                {selected.author || selected.createdAt ? (
                  <p className="text-[11px] text-[var(--muted)]">
                    {[
                      selected.kind === "date" || selected.kind === "signature" ? "" : selected.author,
                      selected.createdAt ? new Date(selected.createdAt).toLocaleString() : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
                {selected.kind === "date" || selected.kind === "signature" || selected.kind === "name" ? (
                  <label className="block text-xs text-[var(--muted)]">
                    Name
                    <input
                      ref={nameInputRef}
                      key={`${selected.id}-name`}
                      className="field-control mt-1"
                      value={selected.kind === "name" ? (selected.text ?? "") : (selected.author ?? "")}
                      onChange={(event) => {
                        const value = event.target.value;
                        const patch =
                          selected.kind === "name"
                            ? { text: value, label: value || "Name" }
                            : { author: value || undefined, label: value || defaultLabel(selected.kind) };
                        usePlanStore.getState().patchMarkup(selected.id, patch, nameHistory.current);
                        nameHistory.current = false;
                      }}
                    />
                  </label>
                ) : null}
                {selected.kind === "text" || selected.kind === "callout" || selected.kind === "date" ? (
                  <label className="block text-xs text-[var(--muted)]">
                    {selected.kind === "date" ? "Date" : "Text"}
                    <input
                      ref={selected.kind === "date" ? undefined : nameInputRef}
                      key={`${selected.id}-text`}
                      className="field-control mt-1"
                      value={selected.text ?? ""}
                      onChange={(event) => {
                        const value = event.target.value;
                        usePlanStore.getState().patchMarkup(
                          selected.id,
                          { text: value, label: value || defaultLabel(selected.kind) },
                          nameHistory.current,
                        );
                        nameHistory.current = false;
                      }}
                    />
                  </label>
                ) : null}
                {selected.kind !== "text" &&
                selected.kind !== "callout" &&
                selected.kind !== "date" &&
                selected.kind !== "name" &&
                selected.kind !== "signature" ? (
                  <label className="block text-xs text-[var(--muted)]">
                    Name
                    <input
                      ref={nameInputRef}
                      key={`${selected.id}-label`}
                      className="field-control mt-1"
                      value={selected.label}
                      onChange={(event) => {
                        const value = event.target.value;
                        usePlanStore.getState().patchMarkup(
                          selected.id,
                          { label: value || defaultLabel(selected.kind) },
                          nameHistory.current,
                        );
                        nameHistory.current = false;
                      }}
                    />
                  </label>
                ) : null}
                {selected.kind === "area" ? (
                  <label className="block text-xs text-[var(--muted)]">
                    Depth ({pageScale?.unit ?? "scale unit"})
                    <input
                      className="field-control mt-1"
                      inputMode="decimal"
                      defaultValue={selected.depth ?? ""}
                      key={`${selected.id}-depth`}
                      onBlur={(event) => {
                        const depth = Number(event.target.value);
                        usePlanStore.getState().patchMarkup(selected.id, { depth: depth > 0 ? depth : undefined });
                      }}
                    />
                  </label>
                ) : null}
                <button type="button" className="btn-secondary w-full py-1.5 text-xs" onClick={() => usePlanStore.getState().deleteMarkup(selected.id)}>
                  Delete
                </button>
              </div>
            ) : (
              <p className="text-xs text-[var(--muted)]">Click a markup on the sheet. Its color, subject, and comment show here.</p>
            )}
            </div>
            <div className={panel === "markups" ? "space-y-3" : "hidden"}>
            <MarkupList
              page={page}
              onSelect={(id) => {
                armTool("select");
                usePlanStore.getState().select(id);
              }}
            />
            </div>
            <div className={panel === "measure" ? "space-y-3" : "hidden"}>
            <div data-testid="plan-totals">
              <p className="field-label">Totals</p>
              {totals.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">Measurements group here by label.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {totals.map((row) => (
                    <li key={`${row.label}-${row.kind}-${row.unit}`} className="flex justify-between gap-2">
                      <span className="truncate">{row.label} <span className="text-[var(--muted)]">{row.kind}</span></span>
                      <span className="shrink-0 font-semibold">{formatMeasure(row.kind, row.total, row.unit)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" className="btn-secondary py-1.5 text-xs" onClick={onExportCsv}>CSV</button>
              <button type="button" className="btn-secondary py-1.5 text-xs" onClick={onExportJson}>Save takeoff</button>
              <label className="btn-secondary cursor-pointer py-1.5 text-center text-xs">
                Load takeoff
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void onImportJson(file);
                  }}
                />
              </label>
              <button type="button" className="btn-secondary py-1.5 text-xs" onClick={() => void onExportPdf()} disabled={busy}>
                Marked PDF
              </button>
            </div>
            <div className="space-y-2 border-t border-[var(--border)] pt-3">
              <p className="field-label">Send to estimate</p>
              <select className="field-control" value={priceListId} onChange={(event) => setPriceListId(event.target.value)}>
                {BLANK_TEMPLATES.filter((item) => item.available && item.priceListId).map((item) => (
                  <option key={item.id} value={item.priceListId}>{item.name}</option>
                ))}
              </select>
              <select className="field-control" value={lengthRole} onChange={(event) => setLengthRole(event.target.value as LengthRole)}>
                <option value="shelf">Lengths become shelves</option>
                <option value="clothes_tube">Lengths become clothes tubes</option>
                <option value="footboard">Lengths become footboards</option>
              </select>
              <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                Lengths and perimeters go into the estimate in millimetres, with the measured size kept in the line note. Areas become custom panels. Counts stay in this quantity list. SCENIKA shelf prices use a stock width, and the longest stock shelf is 903 mm.
              </p>
              <button type="button" className="btn-primary w-full" data-testid="plan-to-estimate" onClick={createEstimate}>
                Create estimate from measurements
              </button>
            </div>
            </div>
            <div className={panel === "markups" ? "space-y-3" : "hidden"}>
            {confirmClear ? (
              <div className="flex gap-1">
                <button
                  type="button"
                  className="btn-secondary flex-1 py-1.5 text-xs"
                  onClick={() => {
                    usePlanStore.getState().clearMarkups();
                    setConfirmClear(false);
                  }}
                >
                  Clear all markups
                </button>
                <button type="button" className="btn-secondary px-2 text-xs" onClick={() => setConfirmClear(false)}>Cancel</button>
              </div>
            ) : (
              <button type="button" className="text-xs text-[var(--muted)] underline" onClick={() => setConfirmClear(true)}>
                Clear markups
              </button>
            )}
            </div>
            </div>
          </aside>
        </div>
        {listOpen ? (
          <MarkupsSheet
            markups={markups}
            scales={scales}
            selectedId={selectedId}
            onOpen={(markup) => {
              setPage(markup.page);
              armTool("select");
              usePlanStore.getState().select(markup.id);
            }}
          />
        ) : null}
        </div>
        </>
      )}
    </div>
  );
}

function MarkupBar({
  tool,
  color,
  onTool,
  onColor,
}: {
  tool: Tool;
  color: string;
  onTool: (tool: Tool) => void;
  onColor: (color: string) => void;
}) {
  return (
    <div className="flex items-stretch gap-1 overflow-x-auto border-b border-black/40 bg-[#2c333a] px-2 py-1">
      {(["view", "mark", "measure", "stamp"] as const).map((group) => (
        <div key={group} className="flex items-center gap-0.5 border-r border-white/15 pr-1">
          {TOOLS.filter((item) => item.group === group).map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
              aria-label={item.label}
              aria-pressed={tool === item.id}
              className={`flex w-11 flex-col items-center gap-0.5 rounded px-1 py-1 text-[9px] leading-none ${
                tool === item.id ? "bg-[#3d8bfd] text-white" : "text-[#d5dde6] hover:bg-white/10"
              }`}
              onMouseDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onTool(item.id);
              }}
              onClick={() => onTool(item.id)}
            >
              <ToolIcon id={item.id} />
              {item.label}
            </button>
          ))}
        </div>
      ))}
      <div className="flex items-center gap-1 px-1">
        {COLORS.map((swatch) => (
          <button
            key={swatch}
            type="button"
            aria-label={swatch}
            className={`h-4 w-4 rounded-full border ${color === swatch ? "border-white ring-2 ring-[#3d8bfd]" : "border-white/40"}`}
            style={{ background: swatch }}
            onClick={() => onColor(swatch)}
          />
        ))}
      </div>
    </div>
  );
}

function ToolIcon({ id }: { id: Tool }) {
  const stroke = "currentColor";
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke={stroke} strokeWidth="1.4" aria-hidden>
      {id === "select" ? <path d="M3 2.5 12.5 8 8 9.2 6.5 13.5Z" /> : null}
      {id === "pan" ? <path d="M8 2.5v4M8 9.5v4M2.5 8h4M9.5 8h4" /> : null}
      {id === "ink" ? <path d="M3 12.5c2-4 3-6 4.5-8.5 1 2 2.2 4 5.5 6.5" /> : null}
      {id === "line" ? <path d="M3 13 13 3" /> : null}
      {id === "arrow" ? <path d="M3 13 13 3M8.5 3H13v4.5" /> : null}
      {id === "rect" ? <rect x="3" y="3.5" width="10" height="9" rx="0.5" /> : null}
      {id === "ellipse" ? <ellipse cx="8" cy="8" rx="5" ry="3.5" /> : null}
      {id === "cloud" ? <path d="M4 10.5a2 2 0 0 1 .4-3.2A2.4 2.4 0 0 1 8 6a2.6 2.6 0 0 1 4.2 1.6 2 2 0 0 1 .3 3.9" /> : null}
      {id === "highlight" ? <path d="M3 11h10M4 8.5 8 4l4 4.5" /> : null}
      {id === "text" ? <path d="M4 4h8M8 4v8M6 12h4" /> : null}
      {id === "callout" ? <path d="M3 3.5h8v6H7L4.5 12V9.5H3Z" /> : null}
      {id === "date" ? <path d="M4 4.5h8v8H4ZM4 7h8M6.5 3v2M9.5 3v2" /> : null}
      {id === "name" ? <path d="M3 12.5 5.2 4h1.2L8.5 12.5M4 9.5h3.4M10 4v8.5M10 8.5h3" /> : null}
      {id === "signature" ? <path d="M2.5 11c1.5-3 2-5 3.2-5s1.2 3 2.4 3 1.4-4 2.6-4 2 4 3 4" /> : null}
      {id === "calibrate" ? <path d="M3 12h10M3 12V8M13 12V8M8 4v5" /> : null}
      {id === "length" ? <path d="M2.5 11.5h11M2.5 9v5M13.5 9v5" /> : null}
      {id === "polylength" ? <path d="M3 12 6 6l4 3 3-5" /> : null}
      {id === "perimeter" ? <path d="M4 11 8 4l4 7Z" /> : null}
      {id === "area" ? <path d="M3.5 11.5 6 4.5h5l2.5 7Z" /> : null}
      {id === "count" ? <path d="M8 3.5v9M3.5 8h9" /> : null}
    </svg>
  );
}

function PageRail({
  doc,
  docToken,
  page,
  pageCount,
  onPick,
}: {
  doc: PdfDoc | null;
  docToken: number;
  page: number;
  pageCount: number;
  onPick: (page: number) => void;
}) {
  return (
    <aside className="flex gap-2 overflow-x-auto border-b border-black/40 bg-[#25292e] p-2 lg:flex-col lg:overflow-y-auto lg:border-b-0 lg:border-r">
      {Array.from({ length: pageCount }, (_, index) => (
        <PageThumb
          key={`${docToken}-${index + 1}`}
          doc={doc}
          pageNumber={index + 1}
          active={page === index + 1}
          onPick={onPick}
        />
      ))}
    </aside>
  );
}

function PageThumb({
  doc,
  pageNumber,
  active,
  onPick,
}: {
  doc: PdfDoc | null;
  pageNumber: number;
  active: boolean;
  onPick: (page: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!doc || !canvas) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      try {
        const pdfPage = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({ scale: 96 / base.width });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const context = canvas.getContext("2d");
        if (!context) return;
        const renderTask = pdfPage.render({ canvasContext: context, viewport });
        task = renderTask;
        await renderTask.promise;
      } catch {
        // A cancelled thumbnail render is expected when the page changes.
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber]);
  return (
    <button
      type="button"
      className={`shrink-0 rounded border p-1 ${active ? "border-[#3d8bfd] bg-[#3d8bfd]/20" : "border-white/20"}`}
      onClick={() => onPick(pageNumber)}
    >
      <canvas ref={canvasRef} className="h-auto w-24 bg-white lg:w-full" />
      <span className="mt-1 block text-center text-[10px] text-[#d5dde6]">{pageNumber}</span>
    </button>
  );
}

function ScaleControls({
  page,
  pageCount,
  pageScaleSource,
}: {
  page: number;
  pageCount: number;
  pageScaleSource?: string;
}) {
  return (
    <div>
      <label className="field-label" htmlFor="plan-preset">Page scale</label>
      <select
        id="plan-preset"
        className="field-control"
        data-testid="plan-preset"
        defaultValue=""
        onChange={(event) => {
          const scale = presetScale(event.target.value);
          event.target.value = "";
          if (!scale) return;
          usePlanStore.getState().setPageScale(page, scale);
          toast.success(`Page ${page}: ${scale.source}`);
        }}
      >
        <option value="">Choose a preset…</option>
        {SCALE_PRESETS.map((preset) => (
          <option key={preset.id} value={preset.id}>{preset.label}</option>
        ))}
      </select>
      <p className="mt-1 text-xs text-[var(--muted)]" data-testid="plan-scale">
        {pageScaleSource ?? "Not set. Calibrate a known dimension or pick a preset."}
      </p>
      <button
        type="button"
        className="btn-secondary mt-2 w-full py-1.5 text-xs"
        disabled={!pageScaleSource}
        onClick={() => usePlanStore.getState().applyScaleToAll(page, pageCount)}
      >
        Use this scale on every page
      </button>
    </div>
  );
}

function LayerControls({
  layerName,
  setLayerName,
}: {
  layerName: string;
  setLayerName: (value: string) => void;
}) {
  const layer = usePlanStore((state) => state.layer);
  const layers = usePlanStore((state) => state.layers);
  const hiddenLayers = usePlanStore((state) => state.hiddenLayers);
  return (
    <div>
      <label className="field-label" htmlFor="plan-layer">Layer</label>
      <select id="plan-layer" className="field-control" value={layer} onChange={(event) => usePlanStore.getState().setLayer(event.target.value)}>
        {layers.map((name) => (
          <option key={name} value={name}>{name}</option>
        ))}
      </select>
      <div className="mt-2 flex gap-1">
        <input className="field-control" placeholder="New layer" value={layerName} onChange={(event) => setLayerName(event.target.value)} />
        <button
          type="button"
          className="btn-secondary px-2 text-xs"
          onClick={() => {
            usePlanStore.getState().addLayer(layerName);
            setLayerName("");
          }}
        >
          Add
        </button>
      </div>
      <ul className="mt-2 space-y-1">
        {layers.map((name) => (
          <li key={name} className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={!hiddenLayers.includes(name)} onChange={() => usePlanStore.getState().toggleLayer(name)} />
            <span>{name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MarkupList({ page, onSelect }: { page: number; onSelect: (id: string) => void }) {
  const markups = usePlanStore((state) => state.markups);
  const scales = usePlanStore((state) => state.scales);
  const selectedId = usePlanStore((state) => state.selectedId);
  const onPage = markups.filter((markup) => markup.page === page);
  return (
    <div>
      <p className="field-label">On this sheet</p>
      <ul className="max-h-40 space-y-1 overflow-y-auto" data-testid="plan-markups">
        {onPage.length === 0 ? (
          <li className="text-xs text-[var(--muted)]">Nothing drawn on this page yet.</li>
        ) : (
          onPage.map((markup) => (
            <li key={markup.id}>
              <button
                type="button"
                className={`flex w-full items-center justify-between gap-2 rounded px-1 py-1 text-left text-xs ${
                  markup.id === selectedId ? "bg-[#eef4fa]" : "hover:bg-[#f4f7fa]"
                }`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onSelect(markup.id);
                }}
                onClick={() => onSelect(markup.id)}
              >
                <span className="truncate">
                  <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: markup.color }} />
                  {markup.label}
                </span>
                <span className="shrink-0 text-[var(--muted)]">{captionFor(markup, scales[markup.page]) ?? markup.kind}</span>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

function rubberPoints(draft: Draft, cursor: Point | null): Point[] {
  if (!cursor) return draft.points;
  if (draft.kind === "length" || draft.kind === "area" || draft.kind === "perimeter") {
    const last = draft.points[draft.points.length - 1];
    if (last && distance(last, cursor) < 0.5) return draft.points;
    return [...draft.points, cursor];
  }
  return draft.points;
}

function measurePlaceholder(tool: Tool): MarkupKind {
  if (tool === "polylength") return "length";
  if (tool === "date" || tool === "name" || tool === "signature") return tool;
  if (tool === "select" || tool === "pan" || tool === "calibrate") return "length";
  return tool;
}

function statusLine(
  tool: Tool,
  hasScale: boolean,
  noting: boolean,
  calibrate: { points: Point[] } | null,
  draft: Draft | null,
  stampPhrase: string | null,
): string {
  if (noting) return "Type the note and place it.";
  if (stampPhrase) return `Click the sheet to place ${stampPhrase}. Esc lets go.`;
  if (calibrate?.points.length === 1) return "Click the other end of the known distance.";
  if (calibrate && calibrate.points.length >= 2) return "Type the real distance for that segment.";
  if (draft && tool === "length") return "Click the end. The line lets go. Esc or another tool cancels.";
  if (draft && (tool === "polylength" || tool === "area" || tool === "perimeter" || tool === "count")) {
    return "Finish, Enter, or pick another tool to place it. Esc cancels.";
  }
  if ((tool === "length" || tool === "polylength" || tool === "area" || tool === "perimeter") && !hasScale) {
    return "Set the page scale first. Esc or another tool lets go of the measurement.";
  }
  switch (tool) {
    case "select":
      return "Click a markup to move it or change its name. Delete removes it.";
    case "pan":
      return "Drag to move around the sheet. Hold Space to pan from any tool.";
    case "calibrate":
      return "Click both ends of a dimension printed on the sheet.";
    case "length":
      return "Click the start, then the end. It is selected so you can rename it.";
    case "polylength":
      return "Click each point, then Finish. It is selected so you can rename it.";
    case "area":
    case "perimeter":
      return "Click each corner, then Finish or click the first point. Esc lets go.";
    case "count":
      return "Click each symbol, then Finish. Another tool lets go.";
    case "text":
      return "Click empty paper to place a note. Click an existing one to edit it.";
    case "date":
      return "Click empty paper to stamp the date. Click an existing stamp to change it.";
    case "name":
      return "Click empty paper to stamp your name. Click an existing name to change it.";
    case "signature":
      return "Draw the signature in the side panel, then click empty paper.";
    case "ink":
      return "Draw on the sheet. Let go of the mouse to finish.";
    default:
      return "Drag on the sheet, then let go.";
  }
}
