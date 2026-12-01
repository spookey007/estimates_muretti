"use client";

import { csvEscape, formatQty, quantityMap, zoneFor } from "@/ost/measure";
import { Icon } from "@/components/ost/icons";
import { viewLabel } from "@/ost/project";
import { downloadText } from "@/ost/store";
import type { Bid, TakeoffObject } from "@/ost/types";
import { unitLabel } from "@/ost/types";
import { Pager, usePage } from "@/components/ost/bits";
import { Fragment, useState } from "react";

export function SummarySheet({ bid, viewId }: { bid: Bid; viewId: string }) {
  const [group, setGroup] = useState<"none" | "type" | "layer">("none");
  const [sort, setSort] = useState<"name" | "qty">("name");
  const all = quantityMap(bid, { viewId, multiplied: true });
  const byPage = bid.pages.map((page) => ({
    page,
    map: quantityMap(bid, { viewId, pageId: page.id, multiplied: false }),
  }));
  const unzoned = bid.objects.filter((object) => object.viewId === viewId && !zoneFor(object, bid.zones));
  const zoneBlocks = bid.zones.map((zone) => ({
    name: `${zone.name}${zone.negative ? " (negative)" : ""}`,
    map: quantityMap(scoped(bid, bid.objects.filter((object) => object.viewId === viewId && zoneFor(object, bid.zones)?.id === zone.id)), {
      viewId,
      multiplied: true,
    }),
  }));
  if (unzoned.length) {
    zoneBlocks.unshift({
      name: "Outside zones",
      map: quantityMap(scoped(bid, unzoned), { viewId, multiplied: true }),
    });
  }

  const exportCsv = () => {
    const lines = [["Group", "Condition", "Qty 1", "Unit", "Qty 2", "Qty 3"].join(",")];
    for (const condition of bid.conditions) {
      const qty = all.get(condition.id);
      if (!qty || !(qty.q1 || qty.q2 || qty.q3)) continue;
      const layer = bid.layers.find((item) => item.id === condition.layerId)?.name ?? "";
      lines.push([group === "layer" ? layer : condition.type, condition.name, qty.q1, condition.unit1, qty.q2, qty.q3].map(csvEscape).join(","));
    }
    downloadText(`${bid.name}-summary.csv`, lines.join("\n"), "text/csv");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#17324d]">{viewLabel(bid, viewId)} summary</h2>
          <p className="text-xs text-[#5c6f82]">Worksheet totals include typical repeats and repeating pages. Page totals are the quantities drawn on that sheet.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <select value={group} onChange={(event) => setGroup(event.target.value as typeof group)} className="h-8 rounded border border-[#c5d0db] bg-white px-2">
            <option value="none">No grouping</option>
            <option value="type">Group by type</option>
            <option value="layer">Group by layer</option>
          </select>
          <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-8 rounded border border-[#c5d0db] bg-white px-2">
            <option value="name">Sort by name</option>
            <option value="qty">Sort by quantity</option>
          </select>
          <button type="button" className="btn-secondary inline-flex items-center gap-1 px-2 py-1" onClick={exportCsv}><Icon name="download" className="h-3.5 w-3.5" /> CSV</button>
        </div>
      </div>
      <Block title="All conditions" bid={bid} map={all} group={group} sort={sort} />
      {byPage.map(({ page, map }) => (
        <Block key={page.id} title={`${page.folder ? `${page.folder} / ` : ""}${page.sheet || page.name} · ${page.scale.label}${page.repeats > 1 ? ` · ×${page.repeats}` : ""}`} bid={bid} map={map} group="none" sort="name" />
      ))}
      {zoneBlocks.map((block) => (
        <Block key={block.name} title={block.name} bid={bid} map={block.map} group="none" sort="name" />
      ))}
    </div>
  );
}

function scoped(bid: Bid, objects: TakeoffObject[]): Bid {
  return { ...bid, objects };
}

function Block({
  title,
  bid,
  map,
  group,
  sort,
}: {
  title: string;
  bid: Bid;
  map: ReturnType<typeof quantityMap>;
  group: "none" | "type" | "layer";
  sort: "name" | "qty";
}) {
  const rows = bid.conditions.filter((condition) => {
    const qty = map.get(condition.id);
    return qty && (qty.q1 || qty.q2 || qty.q3);
  }).sort((a, b) => {
    if (sort === "qty") return (map.get(b.id)?.q1 ?? 0) - (map.get(a.id)?.q1 ?? 0);
    return a.name.localeCompare(b.name);
  });
  const pager = usePage(rows, 8);
  if (rows.length === 0) return null;
  const headingOf = (condition: (typeof rows)[number]) => group === "type"
    ? (condition.type || "General")
    : group === "layer"
      ? (bid.layers.find((layer) => layer.id === condition.layerId)?.name ?? "Layer")
      : "";
  return (
    <section>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#5c6f82]">{title}</h3>
      <div className="overflow-x-auto rounded-lg border border-[#e1e7ee] bg-white">
        <table className="w-full min-w-[32rem] text-left text-xs">
          <tbody>
            {pager.slice.map((condition, index) => {
              const qty = map.get(condition.id)!;
              const heading = headingOf(condition);
              const previous = index === 0 ? pager.slice[0] : pager.slice[index - 1];
              const first = index === 0 || heading !== headingOf(previous);
              return (
                <Fragment key={condition.id}>
                  {first && heading ? (
                    <tr className="bg-[#f4f7fa]">
                      <td colSpan={4} className="px-2 py-1 font-semibold">{heading}</td>
                    </tr>
                  ) : null}
                  <tr className="border-t border-[#eef2f6]">
                    <td className="px-2 py-1.5 font-medium">{condition.name}</td>
                    <td className="px-2 py-1.5">{formatQty(qty.q1, bid.decimals)} {unitLabel(condition.unit1)}</td>
                    <td className="px-2 py-1.5">{condition.quantity2 ? `${formatQty(qty.q2, bid.decimals)} ${unitLabel(condition.unit2)}` : ""}</td>
                    <td className="px-2 py-1.5">{condition.quantity3 ? `${formatQty(qty.q3, bid.decimals)} ${unitLabel(condition.unit3)}` : ""}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager page={pager.page} pages={pager.pages} from={pager.from} to={pager.to} total={pager.total} onPage={pager.setPage} />
    </section>
  );
}
