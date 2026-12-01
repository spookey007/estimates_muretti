import type { SheetRead, SheetTrace } from "@/ost/sheet-read";

export type AiJob = {
  id: string;
  bidId: string;
  bidName: string;
  pageId: string;
  pageLabel: string;
  viewId: string;
  areaId: string;
  status: "running" | "ready" | "failed" | "applied" | "dismissed";
  error: string;
  conditions: { id: string; name: string; style: string }[];
  result: (SheetRead & { traces: SheetTrace[] }) | null;
  createdAt: string;
};
