"use client";

import { workbookHtml, worksheetCsv } from "@/ost/export-report";
import { estimateRows, formatQty, jobTotal, money } from "@/ost/measure";
import { areasInOrder } from "@/ost/measure";
import { downloadText, useOst } from "@/ost/store";
import { viewLabel } from "@/ost/project";
import { unitLabel, type Bid } from "@/ost/types";
import { BASE_VIEW } from "@/ost/types";
import { Pager, usePage } from "@/components/ost/bits";
import { Icon } from "@/components/ost/icons";
import { useMemo, useState } from "react";

export function EstimateSheet({ bid, viewId }: { bid: Bid; viewId: string }) {
  const updateBid = useOst((state) => state.updateBid);
  const [hideZero, setHideZero] = useState(false);
  const [groupType, setGroupType] = useState(false);
  const [areaId, setAreaId] = useState("");
  const rows = useMemo(() => estimateRows(bid, viewId, areaId || undefined), [bid, viewId, areaId]);
  const visible = hideZero ? rows.filter((row) => row.qty.q1 || row.qty.q2 || row.qty.q3 || row.condition.manualQty1 != null) : rows;
  const ordered = groupType
    ? [...visible].sort((a, b) => a.condition.type.localeCompare(b.condition.type) || a.condition.name.localeCompare(b.condition.name))
    : visible;
  const net = visible.reduce((sum, row) => sum + row.total, 0);
  const total = jobTotal(visible, bid.markupPercent);
  const accepted = bid.children.filter((child) => child.kind === "alternate" && child.accepted);
  const orders = bid.children.filter((child) => child.kind === "changeOrder");
  const pager = usePage(ordered, 8);

  const exportCsv = () => downloadText(`${bid.name}-worksheet.csv`, worksheetCsv(bid, viewId), "text/csv");
  const exportExcel = () => downloadText(`${bid.name}-workbook.xls`, workbookHtml(bid, viewId), "application/vnd.ms-excel");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#17324d]">{viewLabel(bid, viewId)} estimate</h2>
          <p className="text-xs text-[#5c6f82]">Quantity 1 × (material + labor + subcontractor). Typical counts are included.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={hideZero} onChange={(event) => setHideZero(event.target.checked)} />
            Hide conditions with no quantity
          </label>
          <select value={areaId} onChange={(event) => setAreaId(event.target.value)} className="h-8 rounded border border-[#c5d0db] bg-white px-2">
            <option value="">All areas</option>
            {areasInOrder(bid).map(({ area, depth }) => (
              <option key={area.id} value={area.id}>{" ".repeat(depth)}{area.name}</option>
            ))}
            {bid.typicalAreas.map((area) => (
              <option key={area.id} value={area.id}>Typical: {area.name}</option>
            ))}
          </select>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={groupType} onChange={(event) => setGroupType(event.target.checked)} />
            Group by type
          </label>
          <button type="button" className="btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs" onClick={exportCsv}><Icon name="download" className="h-3.5 w-3.5" /> CSV</button>
          <button type="button" className="btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs" onClick={exportExcel}><Icon name="table" className="h-3.5 w-3.5" /> Excel</button>
          <button type="button" className="btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs" onClick={() => window.print()}><Icon name="print" className="h-3.5 w-3.5" /> Print</button>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-[#e1e7ee] bg-white">
        <table className="w-full min-w-[68rem] text-left text-xs">
          <thead className="bg-[#f4f7fa] text-[#5c6f82]">
            <tr>
              {["No.", "Condition", "Excel", "Qty 1", "Qty 2", "Qty 3", "Material", "Labor", "Sub", "Total"].map((label) => (
                <th key={label} className="px-2 py-2 font-semibold">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pager.slice.map((row) => (
              <tr key={row.condition.id} className="border-t border-[#eef2f6]">
                <td className="px-2 py-1">{row.condition.number}</td>
                <td className="px-2 py-1">
                  <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: row.condition.color }} />
                  {row.condition.name}
                  <span className="ml-1 text-[#5c6f82]">{groupType ? row.condition.type || row.condition.style : row.condition.style}</span>
                </td>
                <td className="px-2 py-1 text-[#5c6f82]">{row.condition.excelCell || bid.excelSheet}</td>
                <td className="px-2 py-1">
                  <input
                    className="h-7 w-24 rounded border border-[#e1e7ee] px-1"
                    value={row.condition.manualQty1 ?? ""}
                    placeholder={formatQty(row.qty.q1, bid.decimals)}
                    title="Leave blank to use drawn quantity"
                    onChange={(event) => {
                      const text = event.target.value;
                      updateBid(bid.id, (next) => {
                        const condition = next.conditions.find((item) => item.id === row.condition.id);
                        if (!condition) return;
                        condition.manualQty1 = text.trim() === "" ? null : Number(text);
                      });
                    }}
                  />
                  <span className="ml-1 text-[#5c6f82]">{unitLabel(row.condition.unit1)}</span>
                </td>
                <td className="px-2 py-1">{formatQty(row.qty.q2, bid.decimals)} {unitLabel(row.condition.unit2)}</td>
                <td className="px-2 py-1">{formatQty(row.qty.q3, bid.decimals)} {unitLabel(row.condition.unit3)}</td>
                <PriceCell bidId={bid.id} conditionId={row.condition.id} field="priceMaterial" value={row.condition.priceMaterial} />
                <PriceCell bidId={bid.id} conditionId={row.condition.id} field="priceLabor" value={row.condition.priceLabor} />
                <PriceCell bidId={bid.id} conditionId={row.condition.id} field="priceSub" value={row.condition.priceSub} />
                <td className="px-2 py-1 font-semibold">{money(row.total, bid.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={pager.page} pages={pager.pages} from={pager.from} to={pager.to} total={pager.total} onPage={pager.setPage} />
      <div className="flex flex-wrap justify-end gap-6 text-sm">
        <span>Net {money(net, bid.currency)}</span>
        <span>Markup {bid.markupPercent}%</span>
        <strong>Total {money(total, bid.currency)}</strong>
      </div>
      {viewId === BASE_VIEW && (accepted.length > 0 || orders.length > 0) ? (
        <div className="rounded-lg border border-[#e1e7ee] bg-white p-3 text-xs">
          <p className="font-semibold">Child bids</p>
          <p className="mt-1 text-[#5c6f82]">Accepted alternates add to the contract total. Change orders stay separate from the base bid.</p>
          <ul className="mt-2 space-y-1">
            {accepted.map((child) => {
              const childRows = estimateRows(bid, child.id, areaId || undefined);
              const childTotal = jobTotal(childRows, bid.markupPercent);
              return <li key={child.id}>Alternate {child.name}: {money(childTotal, bid.currency)} accepted</li>;
            })}
            {orders.map((child) => {
              const childRows = estimateRows(bid, child.id, areaId || undefined);
              return <li key={child.id}>Change order {child.name}: {money(jobTotal(childRows, bid.markupPercent), bid.currency)} tracked separately</li>;
            })}
          </ul>
          {accepted.length ? (
            <p className="mt-2 font-semibold">
              Base plus accepted alternates {money(total + accepted.reduce((sum, child) => sum + jobTotal(estimateRows(bid, child.id, areaId || undefined), bid.markupPercent), 0), bid.currency)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PriceCell({
  bidId,
  conditionId,
  field,
  value,
}: {
  bidId: string;
  conditionId: string;
  field: "priceMaterial" | "priceLabor" | "priceSub";
  value: number;
}) {
  const updateBid = useOst((state) => state.updateBid);
  return (
    <td className="px-2 py-1">
      <input
        className="h-7 w-20 rounded border border-[#d1fae5] bg-[#f0fdf4] px-1"
        type="number"
        defaultValue={value}
        key={`${conditionId}:${field}:${value}`}
        onBlur={(event) => updateBid(bidId, (next) => {
          const condition = next.conditions.find((item) => item.id === conditionId);
          if (condition) condition[field] = Number(event.target.value) || 0;
        })}
      />
    </td>
  );
}
