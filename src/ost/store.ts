"use client";

import { apiFetch } from "@/lib/client/api-fetch";
import { forgetPdf } from "@/ost/pdf-cache";
import { removePlanFile } from "@/ost/plan-file-client";
import {
  areaDepth,
  cloneCondition,
  createBid,
  emptyChild,
  newId,
  nowIso,
} from "@/ost/project";
import type {
  Annotation,
  Bid,
  BidRevision,
  ChildKind,
  Comment,
  Condition,
  ConditionType,
  DefaultLayer,
  Employee,
  JobStatus,
  PlanPage,
  ProgramOptions,
  StyleSet,
  TakeoffObject,
  TypicalGroup,
  Zone,
} from "@/ost/types";
import { BASE_VIEW, DEFAULT_OPTIONS } from "@/ost/types";
import { create } from "zustand";

const KEY = "muretti-ost-v1";

type Snapshot = { bids: Bid[]; masters: Condition[]; styleSets: StyleSet[] };

type OstState = {
  ready: boolean;
  bids: Bid[];
  masters: Condition[];
  styleSets: StyleSet[];
  employees: Employee[];
  statuses: JobStatus[];
  conditionTypes: ConditionType[];
  defaultLayers: DefaultLayer[];
  options: ProgramOptions;
  activeBidId: string | null;
  revisions: BidRevision[];
  past: string[];
  future: string[];
  hydrate: (data: Partial<OstState>) => void;
  undo: () => void;
  redo: () => void;
  createBid: (name?: string, system?: Bid["unitSystem"]) => string;
  deleteBid: (id: string) => void;
  duplicateBid: (id: string) => string | null;
  setActive: (id: string | null) => void;
  updateBid: (id: string, recipe: (bid: Bid) => void) => void;
  replaceBid: (bid: Bid) => void;
  saveMaster: (condition: Condition) => void;
  deleteMaster: (id: string) => void;
  saveStyleSet: (name: string, conditions: Condition[]) => void;
  deleteStyleSet: (id: string) => void;
  setOptions: (options: ProgramOptions) => void;
  setEmployees: (employees: Employee[]) => void;
  setStatuses: (statuses: JobStatus[]) => void;
  setConditionTypes: (types: ConditionType[]) => void;
  setDefaultLayers: (layers: DefaultLayer[]) => void;
  saveRevision: (bidId: string, label: string, kind: BidRevision["kind"]) => void;
  restoreRevision: (id: string) => boolean;
  deleteRevision: (id: string) => void;
};

function cloneBid(bid: Bid): Bid {
  return structuredClone(bid);
}

function remember(state: OstState): string[] {
  const past = state.past.concat(JSON.stringify({ bids: state.bids, masters: state.masters, styleSets: state.styleSets }));
  return past.slice(-25);
}

function defaultStatuses(): JobStatus[] {
  return [
    { id: "bidding", name: "Bidding", locked: false },
    { id: "submitted", name: "Submitted", locked: false },
    { id: "awarded", name: "Awarded", locked: true },
    { id: "closed", name: "Closed", locked: true },
  ];
}

function defaultTypes(): ConditionType[] {
  return ["General", "Walls", "Floors", "Ceilings", "Openings"].map((name) => ({
    id: name.toLowerCase(),
    name,
  }));
}

function defaultLayers(): DefaultLayer[] {
  return [
    { id: "takeoff", name: "Takeoff", color: "#2563eb" },
    { id: "annotation", name: "Annotation", color: "#e11d48" },
    { id: "zones", name: "Zones", color: "#7c3aed" },
    { id: "architectural", name: "Architectural", color: "#0f766e" },
  ];
}

function bidBody(bid: Bid): string {
  return JSON.stringify({ ...bid, statusId: "", updatedAt: "" });
}

export function normalizeBid(bid: Bid): Bid {
  return {
    ...bid,
    statusId: bid.statusId ?? "",
    estimatorId: bid.estimatorId ?? "",
    excelSheet: bid.excelSheet ?? "",
    objects: (bid.objects ?? []).map((object) => ({
      ...object,
      negative: object.negative === true,
      ai: object.ai === true,
    })),
    typicalGroups: (bid.typicalGroups ?? []).map((group) => ({
      ...group,
      markers: (group.markers ?? []).map((marker) => ({
        ...marker,
        count: marker.count > 0 ? marker.count : 1,
      })),
    })),
    pages: (bid.pages ?? []).map((page) => ({
      ...page,
      folder: page.folder ?? "",
      repeats: page.repeats > 0 ? page.repeats : 1,
      repeatAreaIds: page.repeatAreaIds ?? [],
      overlayPageId: page.overlayPageId ?? "",
      pageSize: page.pageSize ?? "",
    })),
    conditions: (bid.conditions ?? []).map((condition) => ({
      ...condition,
      excelCell: condition.excelCell ?? "",
    })),
  };
}

export const useOst = create<OstState>((set, get) => ({
  ready: false,
  bids: [],
  masters: [],
  styleSets: [],
  employees: [],
  statuses: defaultStatuses(),
  conditionTypes: defaultTypes(),
  defaultLayers: defaultLayers(),
  options: { ...DEFAULT_OPTIONS },
  activeBidId: null,
  revisions: [],
  past: [],
  future: [],
  hydrate: (data) =>
    set({
      ready: true,
      bids: (data.bids ?? []).map(normalizeBid),
      masters: data.masters ?? [],
      styleSets: data.styleSets ?? [],
      employees: data.employees ?? [],
      statuses: data.statuses?.length ? data.statuses : defaultStatuses(),
      conditionTypes: data.conditionTypes?.length ? data.conditionTypes : defaultTypes(),
      defaultLayers: data.defaultLayers?.length ? data.defaultLayers : defaultLayers(),
      options: { ...DEFAULT_OPTIONS, ...data.options },
      activeBidId: data.activeBidId ?? data.bids?.[0]?.id ?? null,
      revisions: Array.isArray(data.revisions) ? data.revisions.slice(0, 80) : [],
      past: [],
      future: [],
    }),
  undo: () => {
    const state = get();
    const previous = state.past[state.past.length - 1];
    if (!previous) return;
    const parsed = JSON.parse(previous) as Snapshot;
    set({
      bids: parsed.bids,
      masters: parsed.masters,
      styleSets: parsed.styleSets,
      past: state.past.slice(0, -1),
      future: state.future.concat(JSON.stringify({ bids: state.bids, masters: state.masters, styleSets: state.styleSets })),
    });
  },
  redo: () => {
    const state = get();
    const next = state.future[state.future.length - 1];
    if (!next) return;
    const parsed = JSON.parse(next) as Snapshot;
    set({
      bids: parsed.bids,
      masters: parsed.masters,
      styleSets: parsed.styleSets,
      future: state.future.slice(0, -1),
      past: remember(state),
    });
  },
  createBid: (name, system) => {
    const state = get();
    const bid = createBid(name, system ?? state.options.unitSystem);
    for (const master of state.defaultLayers) {
      const existing = bid.layers.find((layer) => layer.name === master.name);
      if (existing) existing.color = master.color;
      else bid.layers.push({ id: newId(), name: master.name, color: master.color, visible: true, locked: false, system: false });
    }
    bid.statusId = state.statuses[0]?.id || "bidding";
    set({ bids: state.bids.concat(bid), activeBidId: bid.id, past: remember(state), future: [] });
    return bid.id;
  },
  deleteBid: (id) => {
    const state = get();
    const bids = state.bids.filter((bid) => bid.id !== id);
    set({
      bids,
      revisions: state.revisions.filter((item) => item.bidId !== id),
      activeBidId: state.activeBidId === id ? bids[0]?.id ?? null : state.activeBidId,
      past: remember(state),
      future: [],
    });
    void forgetPdf(id);
    void removePlanFile(id);
  },
  duplicateBid: (id) => {
    const state = get();
    const source = state.bids.find((bid) => bid.id === id);
    if (!source) return null;
    const copy = cloneBid(source);
    copy.id = newId();
    copy.name = `${source.name} copy`;
    copy.createdAt = nowIso();
    copy.updatedAt = copy.createdAt;
    copy.planFileName = "";
    set({ bids: state.bids.concat(copy), activeBidId: copy.id, past: remember(state), future: [] });
    return copy.id;
  },
  setActive: (id) => set({ activeBidId: id }),
  updateBid: (id, recipe) => {
    const state = get();
    const bids = state.bids.map((bid) => {
      if (bid.id !== id) return bid;
      const next = cloneBid(bid);
      recipe(next);
      const locked = state.statuses.find((status) => status.id === bid.statusId)?.locked === true;
      if (locked && bidBody(bid) !== bidBody(next)) return bid;
      next.updatedAt = nowIso();
      return next;
    });
    set({ bids, past: remember(state), future: [] });
  },
  replaceBid: (bid) => {
    const state = get();
    const next = normalizeBid(bid);
    set({
      bids: state.bids.some((item) => item.id === next.id) ? state.bids.map((item) => (item.id === next.id ? next : item)) : state.bids.concat(next),
      activeBidId: next.id,
      past: remember(state),
      future: [],
    });
  },
  saveMaster: (condition) => {
    const state = get();
    const master = cloneCondition(condition, condition.name);
    set({ masters: state.masters.concat(master), past: remember(state), future: [] });
  },
  deleteMaster: (id) => {
    const state = get();
    set({ masters: state.masters.filter((item) => item.id !== id), past: remember(state), future: [] });
  },
  saveStyleSet: (name, conditions) => {
    const state = get();
    const styleSet: StyleSet = { id: newId(), name, conditions: conditions.map((item) => cloneCondition(item)) };
    set({ styleSets: state.styleSets.concat(styleSet), past: remember(state), future: [] });
  },
  deleteStyleSet: (id) => {
    const state = get();
    set({ styleSets: state.styleSets.filter((item) => item.id !== id), past: remember(state), future: [] });
  },
  setOptions: (options) => set({ options }),
  setEmployees: (employees) => {
    const state = get();
    const used = new Set(state.bids.map((bid) => bid.estimatorId).filter(Boolean));
    const kept = state.employees.filter((employee) => used.has(employee.id) && !employees.some((item) => item.id === employee.id));
    set({ employees: employees.concat(kept) });
  },
  setStatuses: (statuses) => {
    const state = get();
    const used = new Set(state.bids.map((bid) => bid.statusId).filter(Boolean));
    const kept = state.statuses.filter((status) => used.has(status.id) && !statuses.some((item) => item.id === status.id));
    set({ statuses: statuses.concat(kept) });
  },
  setConditionTypes: (conditionTypes) => set({ conditionTypes }),
  setDefaultLayers: (defaultLayers) => set({ defaultLayers }),
  saveRevision: (bidId, label, kind) => {
    const state = get();
    const bid = state.bids.find((item) => item.id === bidId);
    if (!bid) return;
    const entry: BidRevision = {
      id: newId(),
      bidId,
      at: nowIso(),
      label: label.trim().slice(0, 80) || (kind === "draft" ? "Draft" : "Revision"),
      kind,
      bid: cloneBid(bid),
    };
    const mine = [entry, ...state.revisions.filter((item) => item.bidId === bidId)].slice(0, 15);
    const others = state.revisions.filter((item) => item.bidId !== bidId);
    set({ revisions: mine.concat(others).slice(0, 80) });
  },
  restoreRevision: (id) => {
    const state = get();
    const revision = state.revisions.find((item) => item.id === id);
    if (!revision) return false;
    const current = state.bids.find((item) => item.id === revision.bidId);
    const locked = state.statuses.find((status) => status.id === current?.statusId)?.locked === true;
    if (locked) return false;
    const copy = cloneBid(revision.bid);
    copy.id = revision.bidId;
    copy.updatedAt = nowIso();
    get().replaceBid(copy);
    return true;
  },
  deleteRevision: (id) => set({ revisions: get().revisions.filter((item) => item.id !== id) }),
}));

function snapshot(): Partial<OstState> | null {
  const { bids, masters, styleSets, employees, statuses, conditionTypes, defaultLayers, options, activeBidId, revisions, ready } = useOst.getState();
  if (!ready) return null;
  return { bids, masters, styleSets, employees, statuses, conditionTypes, defaultLayers, options, activeBidId, revisions };
}

export function persistOst(): void {
  const body = snapshot();
  if (!body || typeof localStorage === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify({ v: 2, ...body }));
}

export async function saveOstRemote(): Promise<void> {
  const body = snapshot();
  if (!body) return;
  const response = await apiFetch("/api/ost", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok && response.status !== 401) {
    throw new Error("Could not save takeoff to the database");
  }
}

export async function loadOst(): Promise<void> {
  try {
    const response = await apiFetch("/api/ost");
    if (response.ok) {
      const body = (await response.json()) as { payload?: Partial<OstState> | null };
      if (body.payload && Array.isArray(body.payload.bids) && body.payload.bids.length > 0) {
        useOst.getState().hydrate(body.payload);
        persistOst();
        return;
      }
    }
  } catch {
    /* The browser copy is the fallback when the database is offline. */
  }
  if (typeof localStorage === "undefined") {
    useOst.getState().hydrate({});
    return;
  }
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      useOst.getState().hydrate({});
      return;
    }
    const parsed = JSON.parse(raw) as Partial<OstState>;
    useOst.getState().hydrate(parsed);
  } catch {
    useOst.getState().hydrate({});
  }
}

export function downloadText(filename: string, text: string, type = "text/plain"): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function addObject(bidId: string, object: TakeoffObject): void {
  useOst.getState().updateBid(bidId, (bid) => {
    bid.objects.push(object);
  });
}

export function patchObject(bidId: string, objectId: string, recipe: (object: TakeoffObject) => void): void {
  useOst.getState().updateBid(bidId, (bid) => {
    const object = bid.objects.find((item) => item.id === objectId);
    if (object) recipe(object);
  });
}

export function removeObject(bidId: string, objectId: string): void {
  useOst.getState().updateBid(bidId, (bid) => {
    bid.objects = bid.objects.filter((item) => item.id !== objectId && item.parentObjectId !== objectId);
  });
}

export function addAnnotation(bidId: string, annotation: Annotation): void {
  useOst.getState().updateBid(bidId, (bid) => {
    bid.annotations.push(annotation);
  });
}

export function addZone(bidId: string, zone: Zone): void {
  useOst.getState().updateBid(bidId, (bid) => {
    bid.zones.push(zone);
  });
}

export function addComment(bidId: string, comment: Comment): void {
  useOst.getState().updateBid(bidId, (bid) => {
    bid.comments.push(comment);
  });
}

export function addChild(bidId: string, kind: ChildKind): string {
  const child = emptyChild(kind);
  useOst.getState().updateBid(bidId, (bid) => {
    bid.children.push(child);
  });
  return child.id;
}

export function addPage(bidId: string, page: PlanPage): void {
  useOst.getState().updateBid(bidId, (bid) => {
    bid.pages.push(page);
  });
}

export function insertConditions(bidId: string, conditions: Condition[]): void {
  useOst.getState().updateBid(bidId, (bid) => {
    const layerId = bid.layers.find((layer) => !layer.system)?.id ?? bid.layers[0]?.id ?? "";
    for (const source of conditions) {
      const copy = cloneCondition(source);
      if (!bid.layers.some((layer) => layer.id === copy.layerId)) copy.layerId = layerId;
      bid.conditions.push(copy);
    }
  });
}

export function canAddArea(bid: Bid, parentId: string | null): boolean {
  return areaDepth(bid.areas, parentId) < 3;
}

export function freshObject(partial: Omit<TakeoffObject, "gridOffset" | "gridRotation" | "bulge" | "backouts" | "parentObjectId" | "manualLength" | "negative" | "ai"> & Partial<TakeoffObject>): TakeoffObject {
  return {
    backouts: [],
    parentObjectId: "",
    manualLength: null,
    bulge: 0,
    gridOffset: { x: 0, y: 0 },
    gridRotation: 0,
    negative: false,
    ai: false,
    ...partial,
  };
}

export function freshGroup(pageId: string, frame: TakeoffObject["points"], name: string): TypicalGroup {
  return { id: newId(), name, pageId, frame, markers: [] };
}

export { BASE_VIEW };
