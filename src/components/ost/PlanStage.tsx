"use client";

import { matchSymbols } from "@/ost/autocount";
import { paintOverlay } from "@/ost/overlay";
import { cloudPolyline, distance, pointInPolygon, polygonArea, polylineLength } from "@/takeoff/geometry";
import {
  attachmentParentStyle,
  chooseHit,
  clampDelta,
  clampPoint,
  cleanPoints,
  containsTakeoff,
  distanceToSegment,
  formatMeasure,
  nearestOnPolyline,
  formatQty,
  objectCentroid,
  quantityMap,
  parseMeasure,
  polygonsOverlap,
  ringInside,
  snapAngle,
  snapAttachmentPoint,
  splitPolygon,
  splitPolyline,
  type SheetHit,
} from "@/ost/measure";
import { freshGroup, freshObject, useOst } from "@/ost/store";
import { newId } from "@/ost/project";
import { unitLabel, type Annotation, type AnnotationKind, type Bid, type Condition, type PlanPage, type Point, type TakeoffObject } from "@/ost/types";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";

export type StudioTool =
  | "select"
  | "pan"
  | "takeoff"
  | "autocount"
  | "calibrate"
  | "split"
  | "dimension"
  | "text"
  | "highlight"
  | "callout"
  | "arrow"
  | "line"
  | "rect"
  | "oval"
  | "cloud"
  | "polygon"
  | "ink"
  | "hotlink"
  | "namedView"
  | "zone"
  | "marker"
  | "comment"
  | "group";

export type Selection =
  | { kind: "object"; id: string }
  | { kind: "annotation"; id: string }
  | { kind: "zone"; id: string }
  | { kind: "comment"; id: string }
  | { kind: "marker"; groupId: string; id: string };

type Draft = { mode: "poly" | "ink" | "drag"; points: Point[]; owner: string };

type PdfDoc = {
  getPage: (page: number) => Promise<{
    getViewport: (params: { scale: number }) => { width: number; height: number };
    render: (params: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void>; cancel: () => void };
  }>;
  destroy: () => void;
};

export function PlanStage({
  bid,
  viewId,
  page,
  pdfBytes,
  zoom,
  tool,
  conditionId,
  alsoConditionIds,
  areaId,
  continuous,
  backout,
  alignGrid,
  author,
  zoneId,
  groupId,
  legend,
  selection,
  selectedIds,
  snapDegrees,
  snapDegreesShift,
  showRightAngle,
  locked,
  scrollerRef,
  onSelect,
  onStatus,
  onReadout,
  onPage,
  onTool,
  areaMark = null,
}: {
  bid: Bid;
  viewId: string;
  page: PlanPage;
  pdfBytes: Uint8Array | null;
  zoom: number;
  tool: StudioTool;
  conditionId: string;
  alsoConditionIds: string[];
  areaId: string;
  continuous: boolean;
  backout: boolean;
  alignGrid: boolean;
  author: string;
  zoneId: string;
  groupId: string;
  legend: boolean;
  selection: Selection | null;
  selectedIds: string[];
  snapDegrees: number;
  snapDegreesShift: number;
  showRightAngle: boolean;
  locked: boolean;
  scrollerRef: RefObject<HTMLDivElement | null>;
  onSelect: (selection: Selection | null, meta?: { shift?: boolean }) => void;
  onStatus: (text: string) => void;
  onReadout: (lengthText: string) => void;
  onPage: (pageId: string) => void;
  onTool: (tool: StudioTool) => void;
  areaMark?: { onPoints: (points: Point[]) => void } | null;
}) {
  const updateBid = useOst((state) => state.updateBid);
  const options = useOst((state) => state.options);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pdfRef = useRef<PdfDoc | null>(null);
  const bidRef = useRef(bid);
  const draftRef = useRef<Draft | null>(null);
  const toolRef = useRef(tool);
  const modeRef = useRef({ continuous, backout, alignGrid });
  const spaceRef = useRef(false);
  const shiftRef = useRef(false);
  const [docToken, setDocToken] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const readoutRef = useRef("");
  const pageQuantities = useMemo(
    () => quantityMap(bid, { viewId, pageId: page.id, multiplied: false }),
    [bid, page.id, viewId],
  );
  const [preview, setPreview] = useState<{ id: string; points: Point[]; backouts: Point[][]; gridOffset: Point } | null>(null);
  const [companions, setCompanions] = useState<{ id: string; points: Point[]; backouts: Point[][]; gridOffset: Point }[]>([]);
  const [nudge, setNudge] = useState<
    | { kind: "annotation" | "zone"; id: string; points: Point[] }
    | { kind: "comment"; id: string; at: Point }
    | { kind: "marker"; groupId: string; id: string; at: Point }
    | null
  >(null);
  const [cal, setCal] = useState<{ points: Point[]; known: string; all: boolean } | null>(null);
  const [textBox, setTextBox] = useState<{ kind: AnnotationKind; points: Point[]; value: string } | null>(null);
  const markPointsRef = useRef<Point[]>([]);
  const markClosedRef = useRef(false);
  const markSession = useRef(false);
  const [markPoints, setMarkPoints] = useState<Point[]>([]);
  const [markCursor, setMarkCursor] = useState<Point | null>(null);
  const marking = Boolean(areaMark);
  if (marking !== markSession.current) {
    markSession.current = marking;
    if (marking) {
      markPointsRef.current = [];
      markClosedRef.current = false;
      setMarkPoints([]);
      setMarkCursor(null);
    }
  }
  const dragRef = useRef<
    | { kind: "pan"; x: number; y: number; left: number; top: number }
    | {
        kind: "move" | "vertex" | "align";
        id: string;
        index: number;
        ring: number;
        start: Point;
        origin: Point[];
        backouts: Point[][];
        grid: Point;
        also: { id: string; origin: Point[]; backouts: Point[][]; grid: Point }[];
      }
    | { kind: "annotation" | "zone"; id: string; start: Point; origin: Point[] }
    | { kind: "comment"; id: string; start: Point; at: Point }
    | { kind: "marker"; groupId: string; id: string; start: Point; at: Point }
    | null
  >(null);
  const finishRef = useRef<() => void>(() => undefined);
  const deleteRef = useRef<() => void>(() => undefined);
  const traceKey = `${tool}|${conditionId}|${page.id}|${viewId}`;

  useEffect(() => {
    bidRef.current = bid;
    toolRef.current = tool;
    modeRef.current = { continuous, backout, alignGrid };
  });

  const replaceDraft = (next: Omit<Draft, "owner"> | null) => {
    const stamped = next ? { ...next, owner: traceKey } : null;
    draftRef.current = stamped;
    setDraft(stamped);
  };

  function ownedDraft(): Draft | null {
    const current = draftRef.current;
    return current && current.owner === traceKey ? current : null;
  }

  useEffect(() => {
    let dead = false;
    const previous = pdfRef.current;
    pdfRef.current = null;
    previous?.destroy();
    (async () => {
      if (!pdfBytes) {
        if (!dead) setDocToken((token) => token + 1);
        return;
      }
      const pdfjs = (await import("pdfjs-dist")) as unknown as {
        GlobalWorkerOptions: { workerSrc: string };
        getDocument: (src: { data: Uint8Array }) => { promise: Promise<PdfDoc> };
      };
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const payload = new Uint8Array(pdfBytes.byteLength);
      payload.set(pdfBytes);
      const doc = await pdfjs.getDocument({ data: payload }).promise;
      if (dead) {
        doc.destroy();
        return;
      }
      pdfRef.current = doc;
      setDocToken((token) => token + 1);
    })().catch((error: unknown) => onStatus(error instanceof Error ? error.message : "Could not read the plan PDF"));
    return () => {
      dead = true;
    };
  }, [pdfBytes, onStatus]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const doc = pdfRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    let cancel = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(page.width * zoom * dpr));
      canvas.height = Math.max(1, Math.floor(page.height * zoom * dpr));
      canvas.style.width = `${page.width * zoom}px`;
      canvas.style.height = `${page.height * zoom}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, page.width * zoom, page.height * zoom);
      if (!doc || page.pdfPageIndex == null) {
        context.strokeStyle = "#d5dde6";
        context.lineWidth = 2;
        context.strokeRect(8, 8, page.width * zoom - 16, page.height * zoom - 16);
        return;
      }
      try {
        const pdfPage = await doc.getPage(page.pdfPageIndex);
        if (cancel) return;
        context.setTransform(1, 0, 0, 1, 0, 0);
        const viewport = pdfPage.getViewport({ scale: zoom * dpr });
        const renderTask = pdfPage.render({ canvasContext: context, viewport });
        task = renderTask;
        await renderTask.promise;
        const overlay = bid.pages.find((item) => item.id === page.overlayPageId && item.id !== page.id && item.pdfPageIndex != null);
        if (!cancel && overlay?.pdfPageIndex) {
          const overlayPage = await doc.getPage(overlay.pdfPageIndex);
          if (cancel) return;
          const offscreen = document.createElement("canvas");
          offscreen.width = canvas.width;
          offscreen.height = canvas.height;
          const overlayContext = offscreen.getContext("2d");
          if (overlayContext) {
            overlayContext.fillStyle = "#ffffff";
            overlayContext.fillRect(0, 0, offscreen.width, offscreen.height);
            const overlayView = overlayPage.getViewport({ scale: canvas.width / Math.max(1, overlay.width) });
            await overlayPage.render({ canvasContext: overlayContext, viewport: overlayView }).promise;
            if (cancel) return;
            context.setTransform(1, 0, 0, 1, 0, 0);
            const basePixels = context.getImageData(0, 0, canvas.width, canvas.height);
            const overlayPixels = overlayContext.getImageData(0, 0, offscreen.width, offscreen.height);
            paintOverlay(basePixels.data, overlayPixels.data);
            context.putImageData(basePixels, 0, 0);
          }
        }
      } catch {
        if (!cancel) onStatus("This sheet is not in the current PDF");
      }
    })();
    return () => {
      cancel = true;
      task?.cancel();
    };
  }, [bid.pages, page, zoom, docToken, onStatus]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      if (areaMark) {
        if (event.key === "Backspace") {
          const next = markPointsRef.current.slice(0, -1);
          markPointsRef.current = next;
          markClosedRef.current = false;
          setMarkPoints(next);
          areaMark.onPoints(next);
          event.preventDefault();
        } else if (event.key === "Enter") {
          closeAreaMark();
          event.preventDefault();
        } else if (event.key === "Escape") {
          markPointsRef.current = [];
          markClosedRef.current = false;
          setMarkPoints([]);
          areaMark.onPoints([]);
        }
        return;
      }
      if (event.code === "Space") {
        spaceRef.current = true;
        event.preventDefault();
      }
      shiftRef.current = event.shiftKey;
      if (event.key === "Escape") replaceDraft(null);
      if (event.key === "Backspace") {
        const current = ownedDraft();
        if (current && current.points.length) replaceDraft({ mode: current.mode, points: current.points.slice(0, -1) });
      }
      if (event.key === "Enter") finishRef.current();
      if (event.key === "Delete") deleteRef.current();
      if (event.key.startsWith("Arrow") && !locked) {
        event.preventDefault();
        const rect = svgRef.current?.getBoundingClientRect();
        const step = rect && rect.width > 0 ? (10 / rect.width) * page.width : 8;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        const ids = selectedIds.length ? selectedIds : selection?.kind === "object" ? [selection.id] : [];
        if (!ids.length || (!dx && !dy)) return;
        updateBid(bid.id, (next) => {
          for (const object of next.objects) {
            if (!ids.includes(object.id)) continue;
            const moved = object.points.map((item) => clampPoint({ x: item.x + dx, y: item.y + dy }, page.width, page.height));
            if (object.parentObjectId) {
              const parent = next.objects.find((item) => item.id === object.parentObjectId);
              const parentSpec = parent ? next.conditions.find((item) => item.id === parent.conditionId) : undefined;
              if (!parent || !parentSpec || !containsTakeoff(parent, parentSpec, moved[0], 12)) continue;
            }
            object.points = moved;
            object.backouts = object.backouts.map((ring) => ring.map((item) => clampPoint({ x: item.x + dx, y: item.y + dy }, page.width, page.height)));
          }
        });
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") spaceRef.current = false;
      shiftRef.current = event.shiftKey;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", up);
    };
  });

  const aiLayer = bid.layers.find((layer) => layer.name === "AI");
  const visibleObjects = bid.objects.filter((object) => object.pageId === page.id && object.viewId === viewId && layerOn(bid, conditionOf(bid, object)?.layerId) && (!object.ai || !aiLayer || aiLayer.visible));

  function eventPoint(event: { clientX: number; clientY: number }): Point {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    if (!rect || rect.width === 0) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - rect.left) / rect.width) * page.width,
      y: ((event.clientY - rect.top) / rect.height) * page.height,
    };
  }

  function tolerance(): number {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 8;
    return (10 / rect.width) * page.width;
  }

  function adjustedCursor(point: Point): Point {
    const current = bidRef.current;
    const active = current.conditions.find((item) => item.id === conditionId);
    const draftNow = ownedDraft();
    let next = point;
    const origin = draftNow?.points[draftNow.points.length - 1];
    if (origin && toolRef.current === "takeoff") {
      const degrees = shiftRef.current ? snapDegreesShift : snapDegrees;
      next = snapAngle(origin, next, degrees);
    }
    if (active?.connect && draftNow?.points.length) {
      const reach = active.connectTolerance * page.scale.pointsPerUnit;
      for (const object of current.objects) {
        if (object.pageId !== page.id || object.viewId !== viewId) continue;
        for (const end of [object.points[0], object.points[object.points.length - 1]]) {
          if (end && distance(end, next) <= reach) next = end;
        }
      }
    }
    if (active?.trim && draftNow && draftNow.points.length) {
      const origin = draftNow.points[draftNow.points.length - 1];
      next = trimToPerpendicular(origin, next, current, page.id, viewId);
    }
    return clampPoint(next, page.width, page.height);
  }

  function finishPoly(explicit?: Point[]) {
    const current = ownedDraft();
    const points = explicit ?? current?.points ?? [];
    if (!current || current.mode === "drag") return;
    const activeTool = toolRef.current;
    const currentBid = bidRef.current;
    const active = currentBid.conditions.find((item) => item.id === conditionId);
    if (activeTool === "takeoff" && active?.style === "linear" && points.length >= 2) {
      commitLinear(points);
      return;
    }
    if ((activeTool === "takeoff" && active?.style === "area") || activeTool === "zone" || activeTool === "polygon") {
      if (points.length >= 3) commitClosed(points);
      return;
    }
    if (activeTool === "split" && points.length >= 2) {
      commitSplit(points);
      return;
    }
    if ((activeTool === "line" || activeTool === "arrow" || activeTool === "dimension" || activeTool === "callout") && points.length >= 2) {
      commitSegment(points.slice(0, 2));
    }
  }

  function canFinish(points: Point[]): boolean {
    const activeTool = toolRef.current;
    const active = bidRef.current.conditions.find((item) => item.id === conditionId);
    if (activeTool === "takeoff" && active?.style === "linear") return points.length >= 2;
    if ((activeTool === "takeoff" && active?.style === "area") || activeTool === "zone" || activeTool === "polygon") return points.length >= 3;
    if (activeTool === "split" || activeTool === "line" || activeTool === "arrow" || activeTool === "dimension" || activeTool === "callout") return points.length >= 2;
    return false;
  }

  function stopMeasuring(event?: { clientX: number; clientY: number }) {
    const current = ownedDraft();
    let points = current?.mode === "poly" ? current.points.map((point) => ({ ...point })) : [];
    if (event && points.length) {
      const at = adjustedCursor(clampPoint(eventPoint(event), page.width, page.height));
      const last = points[points.length - 1];
      const first = points[0];
      const active = bidRef.current.conditions.find((item) => item.id === conditionId);
      const closingArea = ((toolRef.current === "takeoff" && active?.style === "area") || toolRef.current === "zone" || toolRef.current === "polygon")
        && points.length >= 2
        && distance(at, first) <= tolerance();
      if (!closingArea && distance(last, at) > tolerance()) points = points.concat(at);
    }
    const saved = canFinish(points);
    if (saved) finishPoly(points);
    const active = bidRef.current.conditions.find((item) => item.id === conditionId);
    const chain = modeRef.current.continuous && saved && toolRef.current === "takeoff" && active?.style === "linear";
    const keepBackout = modeRef.current.backout && saved;
    if (!chain) replaceDraft(null);
    if (readoutRef.current) {
      readoutRef.current = "";
      onReadout("");
    }
    const drawing = toolRef.current !== "select" && toolRef.current !== "pan";
    if (drawing && !chain && !keepBackout) onTool("select");
    onStatus(chain
      ? "Segment saved. Click the next point. Right-click again to stop."
      : keepBackout
        ? "Opening cut out. Trace another, or turn Backout off."
        : saved
          ? "Saved. The cursor is free. Click the next condition, then click the plan."
          : "Takeoff stopped. Click a condition, then click the plan.");
  }

  function conditionsFor(style: Condition["style"]): Condition[] {
    const current = bidRef.current;
    const ids = [conditionId, ...alsoConditionIds.filter((id) => id !== conditionId)];
    const found: Condition[] = [];
    for (const id of ids) {
      const condition = current.conditions.find((item) => item.id === id);
      if (condition && condition.style === style && !found.some((item) => item.id === condition.id)) found.push(condition);
    }
    return found;
  }

  function commitLinear(points: Point[]) {
    const currentBid = bidRef.current;
    const drawn = conditionsFor("linear");
    if (!drawn.length) return;
    if (!(page.scale.pointsPerUnit > 0)) {
      onStatus("Set the sheet scale before taking off");
      replaceDraft(null);
      return;
    }
    const open = drawn.filter((condition) => !layerLocked(currentBid, condition.layerId));
    if (!open.length) {
      onStatus("That layer is locked");
      replaceDraft(null);
      return;
    }
    const cleaned = cleanPoints(points.map((item) => clampPoint(item, page.width, page.height)), 1, false);
    if (cleaned.length < 2 || polylineLength(cleaned) < 1) {
      onStatus("That segment is too short to count");
      replaceDraft(null);
      return;
    }
    let lastId = "";
    updateBid(currentBid.id, (next) => {
      for (const condition of open) {
        const object = freshObject({
          id: newId(),
          conditionId: condition.id,
          pageId: page.id,
          viewId,
          areaId,
          points: cleaned.map((item) => ({ ...item })),
          bulge: condition.curved ? 12 : 0,
        });
        next.objects.push(object);
        lastId = object.id;
      }
    });
    if (lastId) onSelect({ kind: "object", id: lastId });
    if (continuous) replaceDraft({ mode: "poly", points: [cleaned[cleaned.length - 1]] });
    else replaceDraft(null);
    onStatus(open.length > 1 ? `${open.length} conditions added` : open[0].manualLength ? "Enter the real length in the properties panel." : `${open[0].name} added`);
  }

  function commitClosed(points: Point[]) {
    const activeTool = toolRef.current;
    const currentBid = bidRef.current;
    const cleaned = cleanPoints(points.map((item) => clampPoint(item, page.width, page.height)), 1);
    if (cleaned.length < 3 || polygonArea(cleaned) < 1) {
      onStatus("That shape is too small to count");
      replaceDraft(null);
      return;
    }
    if (activeTool === "zone") {
      const hits = currentBid.zones.some((zone) => zone.pageId === page.id && zone.id !== zoneId && polygonsOverlap(cleaned, zone.points));
      if (hits) {
        onStatus("Zones cannot overlap");
        replaceDraft(null);
        return;
      }
      updateBid(currentBid.id, (next) => {
        const zone = next.zones.find((item) => item.id === zoneId);
        if (zone) {
          zone.points = cleaned;
          zone.pageId = page.id;
        } else {
          next.zones.push({
            id: newId(),
            name: `Zone ${next.zones.length + 1}`,
            layerId: next.layers.find((layer) => layer.name === "Zones")?.id ?? next.layers[0]?.id ?? "",
            color: "#7c3aed",
            negative: false,
            pageId: page.id,
            points: cleaned,
            notes: "",
          });
        }
      });
      replaceDraft(null);
      onStatus("Zone updated");
      return;
    }
    if (activeTool === "polygon") {
      commitAnnotation("polygon", cleaned, "");
      return;
    }
    const selectedObject = selection?.kind === "object" ? currentBid.objects.find((item) => item.id === selection.id) : undefined;
    if (modeRef.current.backout) {
      if (!selectedObject || conditionOf(currentBid, selectedObject)?.style !== "area") {
        onStatus("Select the area you want to cut, then trace the opening inside it.");
        replaceDraft(null);
        return;
      }
    }
    if (modeRef.current.backout && selectedObject && conditionOf(currentBid, selectedObject)?.style === "area") {
      if (!ringInside(cleaned, selectedObject.points)) {
        onStatus("A backout has to sit inside the area");
        replaceDraft(null);
        return;
      }
      updateBid(currentBid.id, (next) => {
        const object = next.objects.find((item) => item.id === selectedObject.id);
        if (object) object.backouts.push(cleaned);
      });
      replaceDraft(null);
      onStatus("Backout added");
      return;
    }
    const drawn = conditionsFor("area");
    if (!drawn.length) return;
    const open = drawn.filter((condition) => !layerLocked(currentBid, condition.layerId));
    if (!open.length) {
      onStatus("That layer is locked");
      replaceDraft(null);
      return;
    }
    if (!(page.scale.pointsPerUnit > 0)) {
      onStatus("Set the sheet scale before taking off");
      replaceDraft(null);
      return;
    }
    let lastId = "";
    updateBid(currentBid.id, (next) => {
      for (const condition of open) {
        const object = freshObject({
          id: newId(),
          conditionId: condition.id,
          pageId: page.id,
          viewId,
          areaId,
          points: cleaned.map((item) => ({ ...item })),
        });
        next.objects.push(object);
        lastId = object.id;
      }
    });
    if (lastId) onSelect({ kind: "object", id: lastId });
    replaceDraft(null);
    onStatus(open.length > 1 ? `${open.length} areas added` : `${open[0].name} added`);
  }

  function commitSegment(points: Point[]) {
    const activeTool = toolRef.current;
    if (activeTool === "dimension") commitAnnotation("dimension", points, "");
    else if (activeTool === "arrow") commitAnnotation("arrow", points, "");
    else if (activeTool === "callout") commitAnnotation("callout", points, "Note");
    else commitAnnotation("line", points, "");
  }

  function commitAnnotation(kind: AnnotationKind, points: Point[], text: string, targetPageId = "") {
    const currentBid = bidRef.current;
    const annotation: Annotation = {
      id: newId(),
      pageId: page.id,
      viewId,
      layerId: currentBid.layers.find((layer) => layer.name === "Annotation")?.id ?? currentBid.layers[0]?.id ?? "",
      kind,
      points,
      text,
      color: kind === "highlight" ? "#fde047" : options.annotationColor,
      targetPageId,
    };
    updateBid(currentBid.id, (next) => next.annotations.push(annotation));
    onSelect({ kind: "annotation", id: annotation.id });
    replaceDraft(null);
    onStatus(`${kind} added`);
  }

  function commitSplit(points: Point[]) {
    const currentBid = bidRef.current;
    if (selection?.kind !== "object") {
      onStatus("Select one takeoff object, then split it");
      replaceDraft(null);
      return;
    }
    const object = currentBid.objects.find((item) => item.id === selection.id);
    const spec = object ? conditionOf(currentBid, object) : undefined;
    if (!object || !spec) return;
    if (spec.style === "linear") {
      const parts = splitPolyline(object.points, points[points.length - 1] ?? points[0]);
      if (!parts) {
        onStatus("Click on the linear segment");
        return;
      }
      updateBid(currentBid.id, (next) => {
        const index = next.objects.findIndex((item) => item.id === object.id);
        if (index < 0) return;
        const copy = { ...next.objects[index], id: newId(), points: parts[1] };
        next.objects[index] = { ...next.objects[index], points: parts[0] };
        next.objects.splice(index + 1, 0, copy);
      });
      replaceDraft(null);
      onStatus("Segment split");
      return;
    }
    if (points.length < 2) return;
    const parts = splitPolygon(object.points, points[0], points[1]);
    if (!parts) {
      onStatus("The cut did not cross the area");
      replaceDraft(null);
      return;
    }
    updateBid(currentBid.id, (next) => {
      const index = next.objects.findIndex((item) => item.id === object.id);
      if (index < 0) return;
      const original = next.objects[index];
      const holes = (ring: Point[]) => original.backouts.filter((hole) => hole.length && pointInPolygon(hole[0], ring));
      next.objects[index] = { ...original, points: parts[0], backouts: holes(parts[0]) };
      next.objects.splice(index + 1, 0, { ...original, id: newId(), points: parts[1], backouts: holes(parts[1]) });
    });
    replaceDraft(null);
    onStatus("Area split");
  }

  function deleteSelection() {
    if (locked) {
      onStatus("This job status is locked. Change the status on the Projects tab to edit takeoff.");
      return;
    }
    if (!selection) return;
    const currentBid = bidRef.current;
    updateBid(currentBid.id, (next) => {
      if (selection.kind === "object") next.objects = next.objects.filter((item) => item.id !== selection.id && item.parentObjectId !== selection.id);
      if (selection.kind === "annotation") next.annotations = next.annotations.filter((item) => item.id !== selection.id);
      if (selection.kind === "zone") next.zones = next.zones.filter((item) => item.id !== selection.id);
      if (selection.kind === "comment") next.comments = next.comments.filter((item) => item.id !== selection.id);
      if (selection.kind === "marker") {
        const group = next.typicalGroups.find((item) => item.id === selection.groupId);
        if (group) group.markers = group.markers.filter((item) => item.id !== selection.id);
      }
    });
    onSelect(null);
  }

  useEffect(() => {
    finishRef.current = finishPoly;
    deleteRef.current = deleteSelection;
  });

  function placePoint(raw: Point) {
    const point = clampPoint(raw, page.width, page.height);
    const activeTool = toolRef.current;
    const currentBid = bidRef.current;
    const active = currentBid.conditions.find((item) => item.id === conditionId);
    if (activeTool === "takeoff" && !active) {
      onStatus("Select a condition first");
      return;
    }
    if (activeTool === "takeoff" && active && (active.style === "count" || active.style === "attachment")) {
      if (!(page.scale.pointsPerUnit > 0)) {
        onStatus("Set the sheet scale before taking off");
        return;
      }
      if (layerLocked(currentBid, active.layerId)) {
        onStatus("That layer is locked");
        return;
      }
      let at = point;
      let parentObjectId = "";
      if (active.style === "count") {
        const drawn = conditionsFor("count");
        const open = (drawn.length ? drawn : [active]).filter((condition) => !layerLocked(currentBid, condition.layerId));
        if (!open.length) {
          onStatus("That layer is locked");
          return;
        }
        let lastId = "";
        updateBid(currentBid.id, (next) => {
          for (const condition of open) {
            const object = freshObject({
              id: newId(),
              conditionId: condition.id,
              pageId: page.id,
              viewId,
              areaId,
              points: [{ ...at }],
              parentObjectId: "",
            });
            next.objects.push(object);
            lastId = object.id;
          }
        });
        if (lastId) onSelect({ kind: "object", id: lastId });
        onStatus(open.length > 1 ? `${open.length} conditions counted` : `${open[0].name} counted`);
        return;
      }
      if (active.style === "attachment") {
        const wanted = attachmentParentStyle(active);
        const parent = currentBid.objects.find((object) => {
          if (object.pageId !== page.id || object.viewId !== viewId) return false;
          const spec = conditionOf(currentBid, object);
          if (!spec || spec.style !== wanted) return false;
          if (active.parentConditionId && spec.id !== active.parentConditionId) return false;
          return containsTakeoff(object, spec, point, tolerance());
        });
        if (!parent) {
          onStatus(wanted === "linear" ? "Click a linear parent" : "Click an area parent");
          return;
        }
        const parentSpec = conditionOf(currentBid, parent)!;
        at = snapAttachmentPoint(point, parent, parentSpec, active, page);
        parentObjectId = parent.id;
      }
      const object = freshObject({
        id: newId(),
        conditionId: active.id,
        pageId: page.id,
        viewId,
        areaId,
        points: [at],
        parentObjectId,
      });
      updateBid(currentBid.id, (next) => next.objects.push(object));
      onSelect({ kind: "object", id: object.id });
      onStatus(`${active.name} counted`);
      return;
    }
    if (activeTool === "text") {
      setTextBox({ kind: "text", points: [point], value: "" });
      return;
    }
    if (activeTool === "comment") {
      const id = newId();
      updateBid(currentBid.id, (next) => {
        next.comments.push({
          id,
          pageId: page.id,
          at: point,
          author: author || "Takeoff",
          text: "Comment",
          createdAt: new Date().toISOString(),
          replies: [],
        });
      });
      onSelect({ kind: "comment", id });
      return;
    }
    if (activeTool === "marker") {
      const group = currentBid.typicalGroups.find((item) => item.id === groupId);
      if (!group) {
        onStatus("Select a typical group first");
        return;
      }
      const id = newId();
      updateBid(currentBid.id, (next) => {
        const target = next.typicalGroups.find((item) => item.id === group.id);
        target?.markers.push({ id, pageId: page.id, areaId, at: point, count: 1 });
      });
      onSelect({ kind: "marker", groupId: group.id, id });
      onStatus("Marker placed");
      return;
    }
    if (activeTool === "calibrate") {
      const current = ownedDraft();
      const points = current ? current.points.concat(point) : [point];
      if (points.length >= 2) {
        setCal({ points: points.slice(0, 2), known: "", all: false });
        replaceDraft(null);
      } else replaceDraft({ mode: "poly", points });
      return;
    }
    if (activeTool === "split" && selection?.kind === "object") {
      const object = currentBid.objects.find((item) => item.id === selection.id);
      const spec = object ? conditionOf(currentBid, object) : undefined;
      if (spec?.style === "linear" && object) {
        commitSplit([point]);
        return;
      }
    }
    const current = ownedDraft() ?? { mode: "poly" as const, points: [] as Point[] };
    if (current.points.length && distance(point, current.points[current.points.length - 1]) < 1) return;
    if (current.points.length >= 3 && distance(point, current.points[0]) <= tolerance() && (active?.style === "area" || activeTool === "zone" || activeTool === "polygon")) {
      finishPoly(current.points);
      return;
    }
    const points = current.points.concat(point);
    replaceDraft({ mode: "poly", points });
    if ((activeTool === "line" || activeTool === "arrow" || activeTool === "dimension" || activeTool === "callout" || (activeTool === "split" && points.length >= 2)) && points.length >= 2) {
      finishPoly(points);
    }
  }

  function snapshot(object: TakeoffObject) {
    return {
      id: object.id,
      origin: object.points.map((item) => ({ ...item })),
      backouts: object.backouts.map((ring) => ring.map((item) => ({ ...item }))),
      grid: { ...object.gridOffset },
    };
  }

  function commitAutoCount(a: Point, b: Point) {
    const canvas = canvasRef.current;
    const condition = conditionsFor("count")[0];
    if (!canvas || !condition) {
      onStatus("Select a count condition, then box one symbol");
      return;
    }
    const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
    if (box.w < 4 || box.h < 4) {
      onStatus("Draw a tight box around one symbol");
      return;
    }
    const context = canvas.getContext("2d");
    if (!context) return;
    const sample = Math.max(1, canvas.width / 480);
    const sw = Math.max(1, Math.round(canvas.width / sample));
    const sh = Math.max(1, Math.round(canvas.height / sample));
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const gray = new Uint8Array(sw * sh);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const sx = Math.min(canvas.width - 1, Math.round(x * sample));
        const sy = Math.min(canvas.height - 1, Math.round(y * sample));
        const index = (sy * canvas.width + sx) * 4;
        gray[y * sw + x] = 255 - (pixels[index] * 0.3 + pixels[index + 1] * 0.59 + pixels[index + 2] * 0.11);
      }
    }
    const scaleX = sw / page.width;
    const scaleY = sh / page.height;
    const hits = matchSymbols(gray, sw, sh, {
      x: box.x * scaleX,
      y: box.y * scaleY,
      w: Math.max(2, box.w * scaleX),
      h: Math.max(2, box.h * scaleY),
    });
    if (!hits.length) {
      onStatus("No matching symbols on this sheet");
      return;
    }
    let lastId = "";
    updateBid(bid.id, (next) => {
      for (const hit of hits) {
        const object = freshObject({
          id: newId(),
          conditionId: condition.id,
          pageId: page.id,
          viewId,
          areaId,
          points: [clampPoint({ x: hit.x / scaleX, y: hit.y / scaleY }, page.width, page.height)],
        });
        next.objects.push(object);
        lastId = object.id;
      }
    });
    if (lastId) onSelect({ kind: "object", id: lastId });
    onStatus(`${hits.length} matching symbols counted`);
  }

  function closeAreaMark(points = markPointsRef.current) {
    if (!areaMark) return;
    if (points.length < 3) {
      onStatus("Click at least three corners, the same way you trace a ceiling.");
      return;
    }
    markPointsRef.current = points;
    markClosedRef.current = true;
    setMarkPoints(points);
    areaMark.onPoints(points);
    onStatus("Shape closed. Resume the estimate to send this area.");
  }

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (event.button === 2) return;
    if (areaMark) {
      const point = clampPoint(eventPoint(event), page.width, page.height);
      const current = markClosedRef.current ? [] : markPointsRef.current;
      if (current.length >= 3 && distance(point, current[0]) <= tolerance()) {
        closeAreaMark(current);
        return;
      }
      if (current.length && distance(point, current[current.length - 1]) < 1) return;
      const next = current.concat(point);
      markPointsRef.current = next;
      markClosedRef.current = false;
      setMarkPoints(next);
      areaMark.onPoints(next);
      return;
    }
    if (locked && tool !== "select" && tool !== "pan") {
      onStatus("This job status is locked. Change the status on the Projects tab to edit takeoff.");
      return;
    }
    svgRef.current?.setPointerCapture(event.pointerId);
    const point = eventPoint(event);
    if (point.x < -8 || point.y < -8 || point.x > page.width + 8 || point.y > page.height + 8) return;
    if (tool === "pan" || spaceRef.current) {
      const scroller = scrollerRef.current;
      dragRef.current = { kind: "pan", x: event.clientX, y: event.clientY, left: scroller?.scrollLeft ?? 0, top: scroller?.scrollTop ?? 0 };
      return;
    }
    if (tool === "select" || alignGrid) {
      const hit = hitTest(point);
      if (!hit) {
        if (!event.shiftKey) onSelect(null);
        return;
      }
      if (locked) {
        onSelect(hit.selection, { shift: event.shiftKey });
        return;
      }
      const alignTarget = alignGrid && hit.selection.kind === "object" && !event.shiftKey
        ? bid.objects.find((item) => item.id === hit.selection.id)
        : undefined;
      if (alignTarget && conditionOf(bid, alignTarget)?.grid && !event.shiftKey) {
        const shot = snapshot(alignTarget);
        onSelect(hit.selection);
        dragRef.current = { kind: "align", id: shot.id, index: 0, ring: -1, start: point, origin: shot.origin, backouts: shot.backouts, grid: shot.grid, also: [] };
        return;
      }
      onSelect(hit.selection, { shift: event.shiftKey });
      if (event.shiftKey) return;
      if (hit.selection.kind === "object") {
        const object = bid.objects.find((item) => item.id === hit.selection.id);
        const spec = object ? conditionOf(bid, object) : undefined;
        if (object && spec && !layerLocked(bid, spec.layerId)) {
          const movingIds = hit.vertex || !selectedIds.includes(object.id) ? [object.id] : selectedIds;
          const shot = snapshot(object);
          dragRef.current = {
            kind: hit.vertex ? "vertex" : "move",
            id: object.id,
            index: hit.vertex?.index ?? 0,
            ring: hit.vertex?.ring ?? -1,
            start: point,
            origin: shot.origin,
            backouts: shot.backouts,
            grid: shot.grid,
            also: movingIds.filter((id) => id !== object.id).flatMap((id) => {
              const other = bid.objects.find((item) => item.id === id);
              const otherSpec = other ? conditionOf(bid, other) : undefined;
              if (!other || !otherSpec || layerLocked(bid, otherSpec.layerId) || other.pageId !== page.id) return [];
              const copy = snapshot(other);
              return [{ id: copy.id, origin: copy.origin, backouts: copy.backouts, grid: copy.grid }];
            }),
          };
        }
      } else if (hit.selection.kind === "annotation") {
        const annotation = bid.annotations.find((item) => item.id === hit.selection.id);
        if (annotation && !layerLocked(bid, annotation.layerId)) {
          dragRef.current = { kind: "annotation", id: annotation.id, start: point, origin: annotation.points.map((item) => ({ ...item })) };
        }
      } else if (hit.selection.kind === "zone") {
        const zone = bid.zones.find((item) => item.id === hit.selection.id);
        if (zone && !layerLocked(bid, zone.layerId)) {
          dragRef.current = { kind: "zone", id: zone.id, start: point, origin: zone.points.map((item) => ({ ...item })) };
        }
      } else if (hit.selection.kind === "comment") {
        const comment = bid.comments.find((item) => item.id === hit.selection.id);
        if (comment) dragRef.current = { kind: "comment", id: comment.id, start: point, at: { ...comment.at } };
      } else if (hit.selection.kind === "marker") {
        const markerSelection = hit.selection;
        const group = bid.typicalGroups.find((item) => item.id === markerSelection.groupId);
        const marker = group?.markers.find((item) => item.id === markerSelection.id);
        if (group && marker) dragRef.current = { kind: "marker", groupId: group.id, id: marker.id, start: point, at: { ...marker.at } };
      }
      return;
    }
    if (tool === "ink" || tool === "highlight" || tool === "rect" || tool === "oval" || tool === "cloud" || tool === "hotlink" || tool === "namedView" || tool === "group" || tool === "autocount") {
      const at = clampPoint(point, page.width, page.height);
      replaceDraft({ mode: tool === "ink" ? "ink" : "drag", points: [at, at] });
      return;
    }
    placePoint(adjustedCursor(point));
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (areaMark) {
      setMarkCursor(clampPoint(eventPoint(event), page.width, page.height));
      return;
    }
    const point = eventPoint(event);
    const drag = dragRef.current;
    if (drag?.kind === "pan") {
      const scroller = scrollerRef.current;
      if (scroller) {
        scroller.scrollLeft = drag.left - (event.clientX - drag.x);
        scroller.scrollTop = drag.top - (event.clientY - drag.y);
      }
      return;
    }
    if (drag && (drag.kind === "move" || drag.kind === "vertex" || drag.kind === "align")) {
      const raw = clampDelta(
        [drag.origin, ...drag.backouts, ...drag.also.flatMap((item) => [item.origin, ...item.backouts])],
        point.x - drag.start.x,
        point.y - drag.start.y,
        page.width,
        page.height,
      );
      if (drag.kind === "align") {
        setPreview({ id: drag.id, points: drag.origin, backouts: drag.backouts, gridOffset: { x: drag.grid.x + raw.x, y: drag.grid.y + raw.y } });
        setCompanions([]);
      } else if (drag.kind === "vertex") {
        const nextPoint = clampPoint(
          drag.ring < 0
            ? { x: drag.origin[drag.index].x + (point.x - drag.start.x), y: drag.origin[drag.index].y + (point.y - drag.start.y) }
            : { x: drag.backouts[drag.ring][drag.index].x + (point.x - drag.start.x), y: drag.backouts[drag.ring][drag.index].y + (point.y - drag.start.y) },
          page.width,
          page.height,
        );
        const points = drag.origin.map((item, index) => (drag.ring < 0 && index === drag.index ? nextPoint : item));
        const backouts = drag.backouts.map((ring, ringIndex) => ring.map((item, index) => (drag.ring === ringIndex && index === drag.index ? nextPoint : item)));
        setPreview({ id: drag.id, points, backouts, gridOffset: drag.grid });
        setCompanions([]);
      } else {
        const step = modeRef.current.alignGrid && page.scale.pointsPerUnit > 0 ? page.scale.pointsPerUnit / 2 : 0;
        const dx = step > 0 ? Math.round(raw.x / step) * step : raw.x;
        const dy = step > 0 ? Math.round(raw.y / step) * step : raw.y;
        setPreview({
          id: drag.id,
          points: drag.origin.map((item) => ({ x: item.x + dx, y: item.y + dy })),
          backouts: drag.backouts.map((ring) => ring.map((item) => ({ x: item.x + dx, y: item.y + dy }))),
          gridOffset: drag.grid,
        });
        setCompanions(drag.also.map((item) => ({
          id: item.id,
          points: item.origin.map((origin) => ({ x: origin.x + dx, y: origin.y + dy })),
          backouts: item.backouts.map((ring) => ring.map((origin) => ({ x: origin.x + dx, y: origin.y + dy }))),
          gridOffset: item.grid,
        })));
      }
      return;
    }
    if (drag && (drag.kind === "annotation" || drag.kind === "zone")) {
      const delta = clampDelta([drag.origin], point.x - drag.start.x, point.y - drag.start.y, page.width, page.height);
      setNudge({ kind: drag.kind, id: drag.id, points: drag.origin.map((item) => ({ x: item.x + delta.x, y: item.y + delta.y })) });
      return;
    }
    if (drag?.kind === "comment" || drag?.kind === "marker") {
      const at = clampPoint({ x: drag.at.x + point.x - drag.start.x, y: drag.at.y + point.y - drag.start.y }, page.width, page.height);
      setNudge(drag.kind === "comment" ? { kind: "comment", id: drag.id, at } : { kind: "marker", groupId: drag.groupId, id: drag.id, at });
      return;
    }
    const shown = adjustedCursor(clampPoint(point, page.width, page.height));
    setCursor(shown);
    const tracingNow = ownedDraft();
    if (tracingNow?.mode === "ink") replaceDraft({ mode: "ink", points: tracingNow.points.concat(shown) });
    if (tracingNow?.mode === "drag") replaceDraft({ mode: "drag", points: [tracingNow.points[0], shown] });
    const realX = page.scale.pointsPerUnit > 0 ? shown.x / page.scale.pointsPerUnit : 0;
    const realY = page.scale.pointsPerUnit > 0 ? shown.y / page.scale.pointsPerUnit : 0;
    const hit = drag || draft ? null : hitTest(shown);
    const nextHover = hit?.selection.kind === "object" ? hit.selection.id : null;
    setHoverId((current) => (current === nextHover ? current : nextHover));
    const trace = ownedDraft()?.points;
    const lengthText = trace && trace.length > 0 && page.scale.pointsPerUnit > 0
      ? formatMeasure(polylineLength(trace.concat(shown)) / page.scale.pointsPerUnit, bid.unitSystem)
      : "";
    if (readoutRef.current !== lengthText) {
      readoutRef.current = lengthText;
      onReadout(lengthText);
    }
    onStatus(`${formatMeasure(realX, bid.unitSystem)} , ${formatMeasure(realY, bid.unitSystem)}${page.scale.verified ? "" : " · scale not verified"}`);
  }

  function onPointerUp(event: React.PointerEvent<SVGSVGElement>) {
    if (areaMark) return;
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag && drag.kind !== "pan") {
      const point = eventPoint(event);
      updateBid(bid.id, (next) => {
        if (drag.kind === "move" || drag.kind === "vertex" || drag.kind === "align") {
          const raw = clampDelta(
            [drag.origin, ...drag.backouts, ...drag.also.flatMap((item) => [item.origin, ...item.backouts])],
            point.x - drag.start.x,
            point.y - drag.start.y,
            page.width,
            page.height,
          );
          const write = (id: string, points: Point[], backouts: Point[][], gridOffset: Point) => {
            const object = next.objects.find((item) => item.id === id);
            if (!object) return;
            if (object.parentObjectId) {
              const parent = next.objects.find((item) => item.id === object.parentObjectId);
              const parentSpec = parent ? next.conditions.find((item) => item.id === parent.conditionId) : undefined;
              const probe = points[0];
              if (!parent || !parentSpec || !probe || !containsTakeoff(parent, parentSpec, probe, 12)) return;
            }
            object.points = points;
            object.backouts = backouts;
            object.gridOffset = gridOffset;
          };
          if (drag.kind === "align") {
            write(drag.id, drag.origin, drag.backouts, { x: drag.grid.x + raw.x, y: drag.grid.y + raw.y });
          } else if (drag.kind === "vertex") {
            const nextPoint = clampPoint(
              drag.ring < 0
                ? { x: drag.origin[drag.index].x + (point.x - drag.start.x), y: drag.origin[drag.index].y + (point.y - drag.start.y) }
                : { x: drag.backouts[drag.ring][drag.index].x + (point.x - drag.start.x), y: drag.backouts[drag.ring][drag.index].y + (point.y - drag.start.y) },
              page.width,
              page.height,
            );
            write(
              drag.id,
              drag.origin.map((item, index) => (drag.ring < 0 && index === drag.index ? nextPoint : item)),
              drag.backouts.map((ring, ringIndex) => ring.map((item, index) => (drag.ring === ringIndex && index === drag.index ? nextPoint : item))),
              drag.grid,
            );
          } else {
            const step = modeRef.current.alignGrid && page.scale.pointsPerUnit > 0 ? page.scale.pointsPerUnit / 2 : 0;
            const dx = step > 0 ? Math.round(raw.x / step) * step : raw.x;
            const dy = step > 0 ? Math.round(raw.y / step) * step : raw.y;
            write(
              drag.id,
              drag.origin.map((item) => ({ x: item.x + dx, y: item.y + dy })),
              drag.backouts.map((ring) => ring.map((item) => ({ x: item.x + dx, y: item.y + dy }))),
              drag.grid,
            );
            for (const item of drag.also) {
              write(
                item.id,
                item.origin.map((origin) => ({ x: origin.x + dx, y: origin.y + dy })),
                item.backouts.map((ring) => ring.map((origin) => ({ x: origin.x + dx, y: origin.y + dy }))),
                item.grid,
              );
            }
          }
        } else if (drag.kind === "annotation") {
          const delta = clampDelta([drag.origin], point.x - drag.start.x, point.y - drag.start.y, page.width, page.height);
          const annotation = next.annotations.find((item) => item.id === drag.id);
          if (annotation) annotation.points = drag.origin.map((item) => ({ x: item.x + delta.x, y: item.y + delta.y }));
        } else if (drag.kind === "zone") {
          const delta = clampDelta([drag.origin], point.x - drag.start.x, point.y - drag.start.y, page.width, page.height);
          const zone = next.zones.find((item) => item.id === drag.id);
          if (zone) zone.points = drag.origin.map((item) => ({ x: item.x + delta.x, y: item.y + delta.y }));
        } else if (drag.kind === "comment") {
          const comment = next.comments.find((item) => item.id === drag.id);
          if (comment) comment.at = clampPoint({ x: drag.at.x + point.x - drag.start.x, y: drag.at.y + point.y - drag.start.y }, page.width, page.height);
        } else if (drag.kind === "marker") {
          const group = next.typicalGroups.find((item) => item.id === drag.groupId);
          const marker = group?.markers.find((item) => item.id === drag.id);
          if (marker) marker.at = clampPoint({ x: drag.at.x + point.x - drag.start.x, y: drag.at.y + point.y - drag.start.y }, page.width, page.height);
        }
      });
      setPreview(null);
      setCompanions([]);
      setNudge(null);
    }
    const current = ownedDraft();
    if (!current || current.mode === "poly") return;
    const [a, b] = current.points;
    if (!a || !b || (current.mode === "drag" && Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2)) {
      replaceDraft(null);
      onStatus("That shape is too small to count");
      return;
    }
    if (tool === "group") {
      if (bid.typicals !== "groups") {
        onStatus("Turn on typical groups in the cover sheet");
        replaceDraft(null);
        return;
      }
      const frame = rectPoints(clampPoint(a, page.width, page.height), clampPoint(b, page.width, page.height));
      updateBid(bid.id, (next) => {
        next.typicalGroups.push(freshGroup(page.id, frame, `Group ${next.typicalGroups.length + 1}`));
      });
      replaceDraft(null);
      onStatus("Typical group frame added. Trace inside it, then place markers.");
      return;
    }
    if (tool === "autocount") {
      commitAutoCount(a, b);
      replaceDraft(null);
      return;
    }
    const kept = current.mode === "ink" ? cleanPoints(current.points, 1) : [clampPoint(a, page.width, page.height), clampPoint(b, page.width, page.height)];
    if (kept.length < 2) {
      replaceDraft(null);
      onStatus("That shape is too small to count");
      return;
    }
    if (tool === "ink") commitAnnotation("ink", kept, "");
    else if (tool === "highlight") commitAnnotation("highlight", kept, "");
    else if (tool === "rect") commitAnnotation("rect", kept, "");
    else if (tool === "oval") commitAnnotation("oval", kept, "");
    else if (tool === "cloud") commitAnnotation("cloud", kept, "");
    else if (tool === "hotlink") commitAnnotation("hotlink", kept, "Link", page.id);
    else if (tool === "namedView") commitAnnotation("namedView", kept, `View ${bid.annotations.length + 1}`);
    else replaceDraft(null);
  }

  function hitTest(point: Point): { selection: Selection; vertex?: { ring: number; index: number } } | null {
    const reach = tolerance();
    const hits: SheetHit[] = [];
    const add = (hit: SheetHit) => hits.push(hit);
    if (selection?.kind === "object") {
      const object = visibleObjects.find((item) => item.id === selection.id);
      const drawn = object && preview?.id === object.id ? preview.points : object?.points ?? [];
      const holes = object && preview?.id === object.id ? preview.backouts : object?.backouts ?? [];
      drawn.forEach((item, index) => {
        const gap = distance(item, point);
        if (gap <= reach) add({ kind: "vertex", id: selection.id, distance: gap, area: 0, order: index, vertexRing: -1, vertexIndex: index });
      });
      holes.forEach((ring, ringIndex) => ring.forEach((item, index) => {
        const gap = distance(item, point);
        if (gap <= reach) add({ kind: "vertex", id: selection.id, distance: gap, area: 0, order: index, vertexRing: ringIndex, vertexIndex: index });
      }));
    }
    bid.comments.filter((item) => item.pageId === page.id).forEach((comment, order) => {
      const gap = distance(nudge?.kind === "comment" && nudge.id === comment.id ? nudge.at : comment.at, point);
      if (gap <= reach) add({ kind: "comment", id: comment.id, distance: gap, area: 0, order, vertexRing: -1, vertexIndex: -1 });
    });
    bid.typicalGroups.forEach((group) => {
      group.markers.forEach((marker, order) => {
        if (marker.pageId !== page.id) return;
        const at = nudge?.kind === "marker" && nudge.id === marker.id ? nudge.at : marker.at;
        const gap = distance(at, point);
        if (gap <= reach) add({ kind: "marker", id: marker.id, groupId: group.id, distance: gap, area: 0, order, vertexRing: -1, vertexIndex: -1 });
      });
    });
    visibleObjects.forEach((object, order) => {
      const spec = conditionOf(bid, object);
      if (!spec) return;
      const drawn = preview?.id === object.id ? { ...object, points: preview.points, backouts: preview.backouts } : object;
      if (spec.style === "linear") {
        const gap = distanceToSegmentLine(drawn.points, point);
        if (gap <= reach) add({ kind: "linear", id: object.id, distance: gap, area: 0, order, vertexRing: -1, vertexIndex: -1 });
      } else if (spec.style === "count" || spec.style === "attachment") {
        const at = drawn.points[0];
        const gap = at ? distance(at, point) : Infinity;
        if (gap <= reach) add({ kind: "count", id: object.id, distance: gap, area: 0, order, vertexRing: -1, vertexIndex: -1 });
      } else if (drawn.points.length >= 3 && pointInPolygon(point, drawn.points)) {
        add({ kind: "area", id: object.id, distance: 0, area: Math.abs(polygonArea(drawn.points)), order, vertexRing: -1, vertexIndex: -1 });
      }
    });
    bid.annotations.forEach((annotation, order) => {
      if (annotation.pageId !== page.id || annotation.viewId !== viewId || !layerOn(bid, annotation.layerId)) return;
      const points = nudge?.kind === "annotation" && nudge.id === annotation.id ? nudge.points : annotation.points;
      const drawn = { ...annotation, points };
      if (!hitsAnnotation(drawn, point, reach)) return;
      const stroked = annotation.kind === "ink" || annotation.kind === "polygon" || annotation.kind === "line" || annotation.kind === "arrow" || annotation.kind === "dimension" || annotation.kind === "text" || annotation.kind === "callout";
      const strokeDistance = points.length >= 2 ? distanceToSegmentLine(points, point) : points[0] ? distance(points[0], point) : reach;
      add({
        kind: stroked ? "linear" : "annotation",
        id: annotation.id,
        distance: stroked ? strokeDistance : 0,
        area: points.length >= 2 ? Math.abs((points[1].x - points[0].x) * (points[1].y - points[0].y)) : 0,
        order,
        vertexRing: -1,
        vertexIndex: -1,
      });
    });
    bid.zones.forEach((zone, order) => {
      if (zone.pageId !== page.id || zone.points.length < 3 || !layerOn(bid, zone.layerId)) return;
      const points = nudge?.kind === "zone" && nudge.id === zone.id ? nudge.points : zone.points;
      const edge = distanceToSegmentLine(points.concat(points[0]), point);
      if (edge <= reach) add({ kind: "edge", id: zone.id, distance: edge, area: Math.abs(polygonArea(points)), order, vertexRing: -1, vertexIndex: -1 });
      else if (pointInPolygon(point, points)) add({ kind: "zone", id: zone.id, distance: 0, area: Math.abs(polygonArea(points)), order, vertexRing: -1, vertexIndex: -1 });
    });
    const chosen = chooseHit(hits);
    if (!chosen) return null;
    if (chosen.kind === "comment") return { selection: { kind: "comment", id: chosen.id } };
    if (chosen.kind === "marker" && chosen.groupId) return { selection: { kind: "marker", groupId: chosen.groupId, id: chosen.id } };
    if (chosen.kind === "annotation" || (chosen.kind === "linear" && bid.annotations.some((item) => item.id === chosen.id))) {
      return { selection: { kind: "annotation", id: chosen.id } };
    }
    if (chosen.kind === "edge" || chosen.kind === "zone") return { selection: { kind: "zone", id: chosen.id } };
    return {
      selection: { kind: "object", id: chosen.id },
      vertex: chosen.kind === "vertex" ? { ring: chosen.vertexRing, index: chosen.vertexIndex } : undefined,
    };
  }

  const tracing = draft?.owner === traceKey ? draft : null;
  const rubber = cursor && tracing?.mode === "poly" ? cursor : null;
  const draftCondition = bid.conditions.find((item) => item.id === conditionId);
  const width = page.width * zoom;
  const height = page.height * zoom;
  const hoverObject = hoverId ? bid.objects.find((item) => item.id === hoverId && item.pageId === page.id) : undefined;
  const hoverCondition = hoverObject ? bid.conditions.find((item) => item.id === hoverObject.conditionId) : undefined;
  const hoverQty = hoverCondition ? pageQuantities.get(hoverCondition.id) : undefined;
  const hoverAt = hoverObject && hoverObject.points.length ? objectCentroid(hoverObject) : null;
  const hoverArea = hoverObject
    ? (bid.areas.find((item) => item.id === hoverObject.areaId)?.name
      ?? bid.typicalAreas.find((item) => item.id === hoverObject.areaId)?.name
      ?? "")
    : "";

  return (
    <div data-plan-stage className="relative" style={{ width, height }}>
      <canvas ref={canvasRef} className="absolute left-0 top-0 bg-white" />
      <svg
        ref={svgRef}
        viewBox={`0 0 ${page.width} ${page.height}`}
        width={width}
        height={height}
        shapeRendering="geometricPrecision"
        textRendering="geometricPrecision"
        className="absolute left-0 top-0 touch-none"
        style={{ cursor: areaMark ? "crosshair" : tool === "pan" ? "grab" : tool === "select" ? "default" : "crosshair" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={(event) => {
          if (areaMark) {
            let points = markPointsRef.current;
            if (points.length >= 2 && distance(points[points.length - 1], points[points.length - 2]) <= tolerance()) points = points.slice(0, -1);
            closeAreaMark(points);
            return;
          }
          const current = ownedDraft();
          if (current?.mode === "poly" && current.points.length) {
            const points = current.points.length >= 2 && distance(current.points[current.points.length - 1], current.points[current.points.length - 2]) <= tolerance()
              ? current.points.slice(0, -1)
              : current.points;
            finishPoly(points);
            return;
          }
          const hit = hitTest(eventPoint(event));
          if (hit?.selection.kind === "annotation") {
            const annotation = bid.annotations.find((item) => item.id === hit.selection.id);
            if (annotation?.kind === "hotlink" && annotation.targetPageId) onPage(annotation.targetPageId);
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          stopMeasuring(event);
        }}
      >
        {bid.zones.filter((zone) => zone.pageId === page.id && layerOn(bid, zone.layerId)).map((zone) => {
          const points = nudge?.kind === "zone" && nudge.id === zone.id ? nudge.points : zone.points;
          return <polygon key={zone.id} points={points.map((point) => `${point.x},${point.y}`).join(" ")} fill={zone.color} fillOpacity={selection?.kind === "zone" && selection.id === zone.id ? 0.2 : 0.08} stroke={zone.color} strokeDasharray="8 6" strokeWidth={2} />;
        })}
        {bid.typicalGroups.filter((group) => group.pageId === page.id).map((group) => (
          <polygon key={group.id} points={group.frame.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#0f766e" strokeDasharray="4 4" strokeWidth={2} />
        ))}
        {visibleObjects.map((object) => {
          const companion = companions.find((item) => item.id === object.id);
          const ghost = preview?.id === object.id ? preview : companion;
          return (
            <ObjectGraphic
              key={object.id}
              bid={bid}
              page={page}
              object={ghost ? { ...object, points: ghost.points, backouts: ghost.backouts, gridOffset: ghost.gridOffset } : object}
              selected={selectedIds.includes(object.id)}
            />
          );
        })}
        {bid.annotations.filter((item) => item.pageId === page.id && item.viewId === viewId && layerOn(bid, item.layerId)).map((annotation) => (
          <AnnotationGraphic
            key={annotation.id}
            annotation={nudge?.kind === "annotation" && nudge.id === annotation.id ? { ...annotation, points: nudge.points } : annotation}
            page={page}
            system={bid.unitSystem}
            selected={selection?.kind === "annotation" && selection.id === annotation.id}
          />
        ))}
        {bid.typicalGroups.flatMap((group) => group.markers.filter((marker) => marker.pageId === page.id).map((marker) => {
          const at = nudge?.kind === "marker" && nudge.id === marker.id ? nudge.at : marker.at;
          return <path key={marker.id} d={`M ${at.x} ${at.y - 10} l 8 16 l -16 0 z`} fill="#0f766e" />;
        }))}
        {bid.comments.filter((comment) => comment.pageId === page.id).map((comment, index) => {
          const at = nudge?.kind === "comment" && nudge.id === comment.id ? nudge.at : comment.at;
          return (
            <g key={comment.id}>
              <circle cx={at.x} cy={at.y} r={12} fill="#f59e0b" />
              <text x={at.x} y={at.y + 4} textAnchor="middle" fontSize={12} fill="#111827">{index + 1}</text>
            </g>
          );
        })}
        {tracing && rubber && draftCondition?.style === "area" && tracing.points.length >= 2 ? (
          <polygon points={tracing.points.concat(rubber).map((point) => `${point.x},${point.y}`).join(" ")} fill={draftCondition.color} fillOpacity={0.2} stroke={draftCondition.color} strokeWidth={2} />
        ) : null}
        {tracing && rubber && draftCondition?.style !== "area" ? <polyline points={tracing.points.concat(rubber).map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke={draftCondition?.color ?? "#111827"} strokeDasharray="6 4" strokeWidth={2} /> : null}
        {showRightAngle && tracing?.mode === "poly" && rubber && tracing.points.length >= 2 && isRightAngle(tracing.points[tracing.points.length - 2], tracing.points[tracing.points.length - 1], rubber) ? (
          <rect x={tracing.points[tracing.points.length - 1].x} y={tracing.points[tracing.points.length - 1].y} width={18} height={18} fill="none" stroke="#16a34a" strokeWidth={2} />
        ) : null}
        {tracing?.mode === "drag" && tracing.points.length === 2 ? <rect {...rectBox(tracing.points[0], tracing.points[1])} fill="none" stroke="#111827" strokeDasharray="6 4" /> : null}
        {markPoints.length ? (
          <g>
            {markPoints.length >= 3 ? <polygon points={markPoints.map((point) => `${point.x},${point.y}`).join(" ")} fill="#1d4ed8" fillOpacity={0.14} stroke="none" /> : null}
            <polyline points={(markClosedRef.current || !markCursor ? markPoints : markPoints.concat(markCursor)).map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#1d4ed8" strokeWidth={2} />
            {markPoints.map((point, index) => <circle key={`${point.x}-${point.y}-${index}`} cx={point.x} cy={point.y} r={index === 0 ? 7 : 4} fill={index === 0 ? "#1d4ed8" : "#ffffff"} stroke="#1d4ed8" strokeWidth={2} />)}
          </g>
        ) : null}
        {legend ? <Legend bid={bid} pageId={page.id} viewId={viewId} /> : null}
      </svg>
      {hoverCondition && hoverQty && hoverAt ? (
        <div
          className="pointer-events-none absolute z-10 max-w-[11rem] border border-[#94a3b8] bg-white px-2 py-1 text-[10px] leading-snug text-[#17324d] shadow"
          style={{ left: Math.min(width - 120, hoverAt.x * zoom + 10), top: Math.min(height - 72, hoverAt.y * zoom + 10) }}
        >
          <p className="font-semibold">{hoverCondition.name}</p>
          <p>{formatQty(hoverQty.q1, bid.decimals)} {unitLabel(hoverCondition.unit1)}</p>
          {hoverCondition.quantity2 ? <p>{formatQty(hoverQty.q2, bid.decimals)} {unitLabel(hoverCondition.unit2)}</p> : null}
          {hoverArea ? <p>{hoverArea}</p> : null}
        </div>
      ) : null}
      {cal ? (
        <form
          className="absolute left-3 top-3 z-10 w-64 space-y-2 rounded-lg border border-[#d5dde6] bg-white p-3 shadow"
          onSubmit={(event) => {
            event.preventDefault();
            const known = parseMeasure(cal.known, bid.unitSystem);
            const pixels = distance(cal.points[0], cal.points[1]);
            if (!known || known <= 0 || pixels <= 0) {
              onStatus(bid.unitSystem === "metric" ? "Type millimeters. 3200 is 3.2 m." : "The last two digits are inches. 1006 is 10' 06\".");
              return;
            }
            const pointsPerUnit = pixels / known;
            updateBid(bid.id, (next) => {
              const label = `Calibrated ${formatMeasure(known, next.unitSystem)}`;
              for (const item of next.pages) {
                if (cal.all || item.id === page.id) item.scale = { ...item.scale, label, pointsPerUnit, verified: true };
              }
            });
            setCal(null);
            onStatus("Scale calibrated and verified");
          }}
        >
          <p className="text-xs font-semibold">Known distance</p>
          <input className="field-control" autoFocus value={cal.known} placeholder={bid.unitSystem === "metric" ? "3200 = 3.2 m" : "1006 = 10' 06\""} onChange={(event) => setCal({ ...cal, known: event.target.value })} />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={cal.all} onChange={(event) => setCal({ ...cal, all: event.target.checked })} />
            Apply to all sheets
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setCal(null)}>Cancel</button>
            <button type="submit" className="btn-primary px-2 py-1 text-xs">Set scale</button>
          </div>
        </form>
      ) : null}
      {textBox ? (
        <form
          className="absolute left-3 top-3 z-10 flex gap-2 rounded-lg border border-[#d5dde6] bg-white p-2 shadow"
          onSubmit={(event) => {
            event.preventDefault();
            commitAnnotation(textBox.kind, textBox.points, textBox.value || "Text");
            setTextBox(null);
          }}
        >
          <input className="field-control" autoFocus value={textBox.value} onChange={(event) => setTextBox({ ...textBox, value: event.target.value })} />
          <button type="submit" className="btn-primary px-2 py-1 text-xs">Add</button>
        </form>
      ) : null}
    </div>
  );
}

function isRightAngle(a: Point, b: Point, c: Point): boolean {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const denom = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (denom < 1) return false;
  const angle = (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / denom))) * 180) / Math.PI;
  return Math.abs(angle - 90) < 3;
}

function conditionOf(bid: Bid, object: TakeoffObject): Condition | undefined {
  return bid.conditions.find((item) => item.id === object.conditionId);
}

function layerOn(bid: Bid, layerId: string | undefined): boolean {
  if (!layerId) return true;
  return bid.layers.find((layer) => layer.id === layerId)?.visible !== false;
}

function layerLocked(bid: Bid, layerId: string | undefined): boolean {
  if (!layerId) return false;
  return bid.layers.find((layer) => layer.id === layerId)?.locked === true;
}

function trimToPerpendicular(origin: Point, cursor: Point, bid: Bid, pageId: string, viewId: string): Point {
  let best = cursor;
  let bestDist = distance(origin, cursor);
  const dx = cursor.x - origin.x;
  const dy = cursor.y - origin.y;
  for (const object of bid.objects) {
    if (object.pageId !== pageId || object.viewId !== viewId) continue;
    const spec = conditionOf(bid, object);
    if (spec?.style !== "linear") continue;
    for (let i = 1; i < object.points.length; i++) {
      const hit = segmentIntersection(origin, cursor, object.points[i - 1], object.points[i]);
      if (!hit) continue;
      const ex = object.points[i].x - object.points[i - 1].x;
      const ey = object.points[i].y - object.points[i - 1].y;
      const denom = Math.hypot(dx, dy) * Math.hypot(ex, ey);
      if (denom === 0) continue;
      const angle = (Math.acos(Math.max(-1, Math.min(1, (dx * ex + dy * ey) / denom))) * 180) / Math.PI;
      if (angle < 60 || angle > 120) continue;
      const dist = distance(origin, hit);
      if (dist > 1 && dist < bestDist) {
        best = hit;
        bestDist = dist;
      }
    }
  }
  return best;
}

function segmentIntersection(p: Point, q: Point, a: Point, b: Point): Point | null {
  const d1x = q.x - p.x;
  const d1y = q.y - p.y;
  const d2x = b.x - a.x;
  const d2y = b.y - a.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((a.x - p.x) * d2y - (a.y - p.y) * d2x) / denom;
  const u = ((a.x - p.x) * d1y - (a.y - p.y) * d1x) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: p.x + t * d1x, y: p.y + t * d1y };
}

function rectPoints(a: Point, b: Point): Point[] {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

function rectBox(a: Point, b: Point) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

function polyPath(points: Point[], closed = false): string {
  if (!points.length) return "";
  return `M ${points.map((point) => `${point.x} ${point.y}`).join(" L ")}${closed ? " Z" : ""}`;
}

function ObjectGraphic({ bid, page, object, selected }: { bid: Bid; page: PlanPage; object: TakeoffObject; selected: boolean }) {
  const condition = conditionOf(bid, object);
  if (!condition) return null;
  const color = condition.color;
  const dash = condition.pattern === "dashed" || condition.pattern === "dots" ? "8 6" : undefined;
  const fill = condition.pattern === "transparent" ? "none" : color;
  if (condition.style === "linear") {
    const bulge = object.bulge || (condition.curved ? 12 : 0);
    const band = condition.thickness > 0 ? condition.thickness * page.scale.pointsPerUnit : selected ? 4 : 2.5;
    const d = curvedPath(object.points, bulge);
    return (
      <g>
        <path d={d} fill="none" stroke={color} strokeWidth={band} strokeDasharray={dash} strokeLinejoin="miter" strokeLinecap="butt" />
        {condition.thickness > 0 ? (
          <path d={d} fill="none" stroke="#f8fafc" strokeWidth={Math.max(1.25, band - 3.2)} strokeLinejoin="miter" strokeLinecap="butt" />
        ) : null}
        {selected ? <VertexHandles object={object} /> : null}
        {object.ai ? <AiTag at={object.points[0]} /> : null}
      </g>
    );
  }
  if (condition.style === "area") {
    const holes = object.backouts.map((ring) => polyPath(ring, true)).join(" ");
    const clip = `clip-${object.id}`;
    const center = objectCentroid(object);
    const hidden = condition.pattern === "transparent";
    return (
      <g>
        <defs>
          <clipPath id={clip}>
            <path d={`${polyPath(object.points, true)} ${holes}`} clipRule="evenodd" />
          </clipPath>
        </defs>
        <path d={`${polyPath(object.points, true)} ${holes}`} fill={fill} fillOpacity={hidden ? 0 : 0.22} fillRule="evenodd" stroke={hidden && !selected ? "none" : color} strokeWidth={selected ? 2.5 : 1.25} strokeDasharray={dash} />
        {condition.grid ? <GridOverlay object={object} condition={condition} page={page} clip={clip} /> : null}
        {selected ? <text x={center.x} y={center.y} textAnchor="middle" fontSize={13} fill="#111827">{condition.name}</text> : null}
        {selected ? <VertexHandles object={object} /> : null}
        {object.ai ? <AiTag at={object.points[0]} /> : null}
      </g>
    );
  }
  const at = object.points[0] ?? { x: 0, y: 0 };
  const wide = condition.shapeW * page.scale.pointsPerUnit >= 90;
  const swinging = condition.style === "count" && !wide && condition.shape !== "circle";
  const windowLike = condition.style === "attachment" || condition.shape.startsWith("window");
  return (
    <g>
      {windowLike ? <WindowMark at={at} rotation={object.gridRotation} length={condition.shapeW * page.scale.pointsPerUnit} color={color} /> : null}
      {wide && !windowLike ? <OverheadDoor at={at} rotation={object.gridRotation} length={condition.shapeW * page.scale.pointsPerUnit} color={color} /> : null}
      {swinging ? <DoorSwing at={at} rotation={object.gridRotation} leaf={condition.shapeW * page.scale.pointsPerUnit} color={color} /> : null}
      {!windowLike && !wide && !swinging ? <circle cx={at.x} cy={at.y} r={selected ? 8 : 5} fill={color} stroke="#fff" strokeWidth={1.5} /> : null}
      {selected ? <text x={at.x + 14} y={at.y - 8} fontSize={12} fill={color}>{condition.name}</text> : null}
      {selected ? <VertexHandles object={object} /> : null}
      {object.ai ? <AiTag at={at} /> : null}
    </g>
  );
}

function AiTag({ at }: { at: Point | undefined }) {
  if (!at) return null;
  return (
    <g>
      <rect x={at.x + 4} y={at.y - 14} width={16} height={11} rx={2} fill="#c9a227" />
      <text x={at.x + 12} y={at.y - 6} textAnchor="middle" fontSize={8} fontWeight={700} fill="#3b2c00">AI</text>
    </g>
  );
}

function DoorSwing({ at, rotation, leaf, color }: { at: Point; rotation: number; leaf: number; color: string }) {
  const size = Math.max(18, leaf);
  return (
    <g transform={`translate(${at.x} ${at.y}) rotate(${rotation})`} fill="none" stroke={color} strokeWidth={1.4}>
      <line x1={0} y1={0} x2={0} y2={-size} />
      <path d={`M 0 ${-size} A ${size} ${size} 0 0 1 ${-size} 0`} />
    </g>
  );
}

function OverheadDoor({ at, rotation, length, color }: { at: Point; rotation: number; length: number; color: string }) {
  const half = Math.max(12, length / 2);
  return (
    <g transform={`translate(${at.x} ${at.y}) rotate(${rotation})`} fill="none" stroke={color} strokeWidth={2}>
      <line x1={-half} y1={-3.5} x2={half} y2={-3.5} />
      <line x1={-half} y1={3.5} x2={half} y2={3.5} />
    </g>
  );
}

function WindowMark({ at, rotation, length, color }: { at: Point; rotation: number; length: number; color: string }) {
  const half = Math.max(14, length / 2);
  return (
    <g transform={`translate(${at.x} ${at.y}) rotate(${rotation})`} fill="none" stroke={color} strokeWidth={1.6}>
      <line x1={-half} y1={-3.5} x2={half} y2={-3.5} />
      <line x1={-half} y1={0} x2={half} y2={0} />
      <line x1={-half} y1={3.5} x2={half} y2={3.5} />
    </g>
  );
}

function VertexHandles({ object }: { object: TakeoffObject }) {
  return (
    <g>
      {object.points.map((point, index) => (
        <rect key={`v-${index}`} x={point.x - 4} y={point.y - 4} width={8} height={8} fill="#ffffff" stroke="#111827" strokeWidth={1.5} />
      ))}
      {object.backouts.flatMap((ring, ringIndex) => ring.map((point, index) => (
        <rect key={`b-${ringIndex}-${index}`} x={point.x - 4} y={point.y - 4} width={8} height={8} fill="#ffffff" stroke="#9f1239" strokeWidth={1.5} />
      )))}
    </g>
  );
}

function GridOverlay({ object, condition, page, clip }: { object: TakeoffObject; condition: Condition; page: PlanPage; clip: string }) {
  const tileW = condition.tileW * page.scale.pointsPerUnit;
  const tileH = condition.tileH * page.scale.pointsPerUnit;
  if (!(tileW > 4) || !(tileH > 4)) return null;
  const center = objectCentroid(object);
  const lines = [];
  for (let i = -30; i <= 30; i++) {
    lines.push(<line key={`v${i}`} x1={i * tileW} y1={-4000} x2={i * tileW} y2={4000} stroke={condition.color} strokeWidth={1} strokeOpacity={0.45} vectorEffect="non-scaling-stroke" />);
    lines.push(<line key={`h${i}`} y1={i * tileH} x1={-4000} y2={i * tileH} x2={4000} stroke={condition.color} strokeWidth={1} strokeOpacity={0.45} vectorEffect="non-scaling-stroke" />);
  }
  return (
    <g clipPath={`url(#${clip})`}>
      <g transform={`translate(${center.x} ${center.y}) rotate(${object.gridRotation}) translate(${object.gridOffset.x} ${object.gridOffset.y})`}>
        {lines}
      </g>
    </g>
  );
}

function curvedPath(points: Point[], bulge: number): string {
  if (!points.length) return "";
  if (!(Math.abs(bulge) > 0) || points.length < 2) return polyPath(points);
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const cx = (a.x + b.x) / 2 - (dy / len) * bulge;
    const cy = (a.y + b.y) / 2 + (dx / len) * bulge;
    path += ` Q ${cx} ${cy} ${b.x} ${b.y}`;
  }
  return path;
}

function AnnotationGraphic({
  annotation,
  page,
  system,
  selected,
}: {
  annotation: Annotation;
  page: PlanPage;
  system: Bid["unitSystem"];
  selected: boolean;
}) {
  const [a, b] = annotation.points;
  const color = annotation.color;
  const width = selected ? 3 : 2;
  if (!a) return null;
  if (annotation.kind === "ink" || annotation.kind === "polygon") {
    return <polyline points={annotation.points.map((point) => `${point.x},${point.y}`).join(" ")} fill={annotation.kind === "polygon" ? "none" : "none"} stroke={color} strokeWidth={width} />;
  }
  if ((annotation.kind === "line" || annotation.kind === "arrow" || annotation.kind === "dimension" || annotation.kind === "callout") && b) {
    const label = annotation.kind === "dimension"
      ? formatMeasure(distance(a, b) / page.scale.pointsPerUnit, system)
      : annotation.text;
    return (
      <g>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={width} />
        {annotation.kind === "arrow" || annotation.kind === "callout" ? <ArrowHead a={a} b={b} color={color} /> : null}
        {label ? <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6} fontSize={14} fill={color}>{label}</text> : null}
      </g>
    );
  }
  if (!b) {
    return <text x={a.x} y={a.y} fontSize={20} fontWeight={600} fill={color}>{annotation.text}</text>;
  }
  if (annotation.kind === "cloud") {
    const points = cloudPolyline(a, b);
    return <polyline points={points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke={color} strokeWidth={width} />;
  }
  const box = rectBox(a, b);
  if (annotation.kind === "oval") return <ellipse cx={box.x + box.width / 2} cy={box.y + box.height / 2} rx={box.width / 2} ry={box.height / 2} fill="none" stroke={color} strokeWidth={width} />;
  return (
    <g>
      <rect {...box} fill={annotation.kind === "highlight" ? color : "none"} fillOpacity={annotation.kind === "highlight" ? 0.45 : 0} stroke={annotation.kind === "highlight" ? "none" : color} strokeWidth={width} strokeDasharray={annotation.kind === "namedView" || annotation.kind === "hotlink" ? "6 4" : undefined} />
      {annotation.text ? <text x={box.x + 6} y={box.y + 18} fontSize={14} fill="#111827">{annotation.text}</text> : null}
    </g>
  );
}

function ArrowHead({ a, b, color }: { a: Point; b: Point; color: string }) {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const left = { x: b.x - 14 * Math.cos(angle - 0.4), y: b.y - 14 * Math.sin(angle - 0.4) };
  const right = { x: b.x - 14 * Math.cos(angle + 0.4), y: b.y - 14 * Math.sin(angle + 0.4) };
  return <polygon points={`${b.x},${b.y} ${left.x},${left.y} ${right.x},${right.y}`} fill={color} />;
}

function hitsAnnotation(annotation: Annotation, point: Point, reach: number): boolean {
  if (annotation.kind === "ink" || annotation.kind === "polygon" || annotation.kind === "line" || annotation.kind === "arrow" || annotation.kind === "dimension") {
    return !!nearestOnPolyline(annotation.points, point, annotation.kind === "polygon") && distanceToSegmentLine(annotation.points, point) <= reach;
  }
  const [a, b] = annotation.points;
  if (!a) return false;
  if (!b) return distance(a, point) <= reach * 2;
  const box = rectBox(a, b);
  return point.x >= box.x - reach && point.x <= box.x + box.width + reach && point.y >= box.y - reach && point.y <= box.y + box.height + reach;
}

function distanceToSegmentLine(points: Point[], point: Point): number {
  let best = Infinity;
  const count = points.length;
  for (let i = 1; i < count; i++) best = Math.min(best, distanceToSegment(point, points[i - 1], points[i]));
  return best;
}

function Legend({ bid, pageId, viewId }: { bid: Bid; pageId: string; viewId: string }) {
  const used = new Set(bid.objects.filter((object) => object.pageId === pageId && object.viewId === viewId).map((object) => object.conditionId));
  const rows = bid.conditions.filter((condition) => used.has(condition.id));
  if (!rows.length) return null;
  return (
    <g onPointerDown={(event) => event.stopPropagation()}>
      <rect x={16} y={16} width={220} height={24 + rows.length * 18} fill="#ffffff" fillOpacity={0.92} stroke="#d5dde6" />
      {rows.map((condition, index) => (
        <g key={condition.id}>
          <rect x={24} y={28 + index * 18} width={12} height={12} fill={condition.color} />
          <text x={42} y={38 + index * 18} fontSize={12} fill="#17324d">{condition.name}</text>
        </g>
      ))}
    </g>
  );
}
