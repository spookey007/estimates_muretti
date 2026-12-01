import { cleanPoints, containsTakeoff } from "@/ost/measure";
import { newId } from "@/ost/project";
import { freshObject } from "@/ost/store";
import type { SheetRead, SheetTrace } from "@/ost/sheet-read";
import { shapeFamily, type Bid, type Layer } from "@/ost/types";

export function ensureAiLayer(bid: Bid): Layer {
  const existing = bid.layers.find((layer) => layer.name === "AI");
  if (existing) return existing;
  const layer: Layer = { id: newId(), name: "AI", color: "#c9a227", visible: true, locked: false, system: true };
  bid.layers.unshift(layer);
  return layer;
}

export function applyAiToBid(
  bid: Bid,
  input: { pageId: string; viewId: string; areaId: string; read: SheetRead & { traces: SheetTrace[] } },
): number {
  const page = bid.pages.find((item) => item.id === input.pageId);
  if (!page) return 0;
  ensureAiLayer(bid);
  if (input.read.scale && !page.scale.verified) page.scale = { ...input.read.scale, verified: false };
  if (input.read.sheet && page.sheet === "Sheet") page.sheet = input.read.sheet;
  if (input.read.name && (page.name === "Sheet" || page.name === "Page")) page.name = input.read.name;
  let added = 0;
  for (const trace of input.read.traces) {
    const condition = bid.conditions.find((item) => item.id === trace.id);
    if (!condition) continue;
    for (const path of trace.paths) {
      const points = cleanPoints(
        path.map((point) => ({ x: point.x * page.width, y: point.y * page.height })),
        1.5,
        condition.style !== "linear",
      );
      if (points.length < (condition.style === "area" ? 3 : condition.style === "linear" ? 2 : 1)) continue;
      const object = freshObject({
        id: newId(),
        conditionId: condition.id,
        pageId: page.id,
        viewId: input.viewId,
        areaId: input.areaId,
        points,
        ai: true,
      });
      if (condition.style === "attachment" && condition.shape) {
        const parent = bid.objects.find((item) => {
          const owner = bid.conditions.find((entry) => entry.id === item.conditionId);
          return owner && item.pageId === page.id && shapeFamily(owner.shape) === shapeFamily(condition.shape) && containsTakeoff(item, owner, points[0], 18);
        });
        if (parent) object.parentObjectId = parent.id;
      }
      bid.objects.push(object);
      added += 1;
    }
  }
  return added;
}
