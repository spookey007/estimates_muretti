"use client";

import type { Markup, PageScale, Tool } from "@/takeoff/types";
import { create } from "zustand";

const HISTORY_LIMIT = 80;

type PlanState = {
  tool: Tool;
  color: string;
  strokeWidth: number;
  label: string;
  layer: string;
  layers: string[];
  hiddenLayers: string[];
  markups: Markup[];
  scales: Record<number, PageScale>;
  selectedId: string | null;
  past: Markup[][];
  future: Markup[][];
  setTool: (tool: Tool) => void;
  setColor: (color: string) => void;
  setStrokeWidth: (strokeWidth: number) => void;
  setLabel: (label: string) => void;
  setLayer: (layer: string) => void;
  addLayer: (name: string) => void;
  toggleLayer: (name: string) => void;
  select: (id: string | null) => void;
  commitMarkup: (markup: Markup) => void;
  patchMarkup: (id: string, patch: Partial<Omit<Markup, "id">>, history?: boolean) => void;
  deleteMarkup: (id: string) => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
  setPageScale: (page: number, scale: PageScale) => void;
  applyScaleToAll: (fromPage: number, pageCount: number) => void;
  loadSession: (
    markups: Markup[],
    scales: Record<number, PageScale>,
    layers: string[],
  ) => void;
  clearMarkups: () => void;
};

function remembered(state: PlanState): Pick<PlanState, "past" | "future"> {
  return {
    past: [...state.past, state.markups].slice(-HISTORY_LIMIT),
    future: [],
  };
}

export const usePlanStore = create<PlanState>((set, get) => ({
  tool: "select",
  color: "#e11d48",
  strokeWidth: 2,
  label: "",
  layer: "Takeoff",
  layers: ["Markups", "Takeoff"],
  hiddenLayers: [],
  markups: [],
  scales: {},
  selectedId: null,
  past: [],
  future: [],
  setTool: (tool) => set({ tool }),
  setColor: (color) => set({ color }),
  setStrokeWidth: (strokeWidth) => set({ strokeWidth }),
  setLabel: (label) => set({ label }),
  setLayer: (layer) => set({ layer }),
  addLayer: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((state) => ({
      layers: state.layers.includes(trimmed) ? state.layers : [...state.layers, trimmed],
      layer: trimmed,
    }));
  },
  toggleLayer: (name) =>
    set((state) => ({
      hiddenLayers: state.hiddenLayers.includes(name)
        ? state.hiddenLayers.filter((layer) => layer !== name)
        : [...state.hiddenLayers, name],
    })),
  select: (selectedId) => set({ selectedId }),
  commitMarkup: (markup) =>
    set((state) => ({
      ...remembered(state),
      markups: [...state.markups, markup],
      selectedId: markup.id,
    })),
  patchMarkup: (id, patch, history = true) =>
    set((state) => ({
      ...(history ? remembered(state) : {}),
      markups: state.markups.map((markup) =>
        markup.id === id ? { ...markup, ...patch } : markup,
      ),
    })),
  deleteMarkup: (id) =>
    set((state) => ({
      ...remembered(state),
      markups: state.markups.filter((markup) => markup.id !== id),
      selectedId: state.selectedId === id ? null : state.selectedId,
    })),
  deleteSelected: () => {
    const id = get().selectedId;
    if (id) get().deleteMarkup(id);
  },
  undo: () =>
    set((state) => {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        past: state.past.slice(0, -1),
        future: [...state.future, state.markups],
        markups: previous,
        selectedId: null,
      };
    }),
  redo: () =>
    set((state) => {
      const next = state.future[state.future.length - 1];
      if (!next) return state;
      return {
        future: state.future.slice(0, -1),
        past: [...state.past, state.markups],
        markups: next,
        selectedId: null,
      };
    }),
  setPageScale: (page, scale) =>
    set((state) => ({ scales: { ...state.scales, [page]: scale } })),
  applyScaleToAll: (fromPage, pageCount) =>
    set((state) => {
      const current = state.scales[fromPage];
      if (!current) return state;
      const scales: Record<number, PageScale> = { ...state.scales };
      for (let page = 1; page <= pageCount; page++) scales[page] = { ...current };
      return { scales };
    }),
  loadSession: (markups, scales, layers) =>
    set({
      markups,
      scales,
      layers: layers.length ? layers : ["Markups", "Takeoff"],
      hiddenLayers: [],
      past: [],
      future: [],
      selectedId: null,
    }),
  clearMarkups: () =>
    set((state) => ({
      ...remembered(state),
      markups: [],
      selectedId: null,
    })),
}));
