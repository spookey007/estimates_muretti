import { viewLabel } from "@/ost/project";
import { csvEscape, estimateRows, jobTotal, quantityMap, zoneFor } from "@/ost/measure";
import type { Bid, QuantityTriple } from "@/ost/types";

function num(value: number, decimals: number): string {
  return value.toFixed(decimals);
}

function row(cells: (string | number)[]): string {
  return cells.map(csvEscape).join(",");
}

/** Worksheet tab, matching On-Screen Takeoff's CSV export of the estimate. */
export function worksheetCsv(bid: Bid, viewId: string): string {
  const rows = estimateRows(bid, viewId);
  const net = rows.reduce((sum, item) => sum + item.total, 0);
  const lines = [
    row(["Number", "Condition", "Type", "Style", "Excel", "Qty 1", "Unit", "Qty 2", "Unit", "Qty 3", "Unit", "Material", "Labor", "Sub", "Total"]),
  ];
  for (const item of rows) {
    const condition = item.condition;
    lines.push(row([
      condition.number, condition.name, condition.type, condition.style, condition.excelCell || bid.excelSheet,
      num(item.qty.q1, bid.decimals), condition.unit1, num(item.qty.q2, bid.decimals), condition.unit2,
      num(item.qty.q3, bid.decimals), condition.unit3, condition.priceMaterial, condition.priceLabor, condition.priceSub, num(item.total, bid.decimals),
    ]));
  }
  lines.push(row(["", "Net", "", "", "", "", "", "", "", "", "", "", "", "", num(net, bid.decimals)]));
  lines.push(row(["", "Total with markup", "", "", "", "", "", "", "", "", "", "", "", "", num(jobTotal(rows, bid.markupPercent), bid.decimals)]));
  return lines.join("\n");
}

/** Takeoff tab: one row per condition, the three results, no prices. */
export function takeoffCsv(bid: Bid, viewId: string): string {
  const map = quantityMap(bid, { viewId, multiplied: true });
  const lines = [row(["Number", "Condition", "Folder", "Type", "Qty 1", "Unit", "Qty 2", "Unit", "Qty 3", "Unit"])];
  for (const condition of bid.conditions) {
    const qty = map.get(condition.id);
    lines.push(row([
      condition.number, condition.name, condition.folder, condition.type,
      num(qty?.q1 ?? 0, bid.decimals), condition.unit1,
      num(qty?.q2 ?? 0, bid.decimals), condition.unit2,
      num(qty?.q3 ?? 0, bid.decimals), condition.unit3,
    ]));
  }
  return lines.join("\n");
}

function esc(value: unknown): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function table(headers: string[], body: unknown[][]): string {
  const head = `<tr>${headers.map((header) => `<th>${esc(header)}</th>`).join("")}</tr>`;
  const rows = body.map((cells) => `<tr>${cells.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("");
  return `<table border="1" cellspacing="0" cellpadding="4">${head}${rows}</table>`;
}

function qtyCells(bid: Bid, qty: QuantityTriple | undefined, condition: Bid["conditions"][number]): string[] {
  return [
    num(qty?.q1 ?? 0, bid.decimals), condition.unit1,
    num(qty?.q2 ?? 0, bid.decimals), condition.unit2,
    num(qty?.q3 ?? 0, bid.decimals), condition.unit3,
  ];
}

/**
 * One workbook Excel can open. On-Screen Takeoff sends the Projects, Summary,
 * and Estimate reports to Excel from Print Preview. This file holds those reports together.
 */
export function workbookHtml(bid: Bid, viewId: string): string {
  const rows = estimateRows(bid, viewId);
  const net = rows.reduce((sum, item) => sum + item.total, 0);
  const total = jobTotal(rows, bid.markupPercent);
  const all = quantityMap(bid, { viewId, multiplied: true });
  const cover = table(
    ["Field", "Value"],
    [
      ["Bid", bid.name],
      ["Job number", bid.jobNo],
      ["Client", bid.client],
      ["Location", bid.location],
      ["Estimator", bid.estimator],
      ["Bid date", bid.bidDate],
      ["Due", bid.dueDate],
      ["View", viewLabel(bid, viewId)],
      ["Markup %", bid.markupPercent],
      ["Currency", bid.currency],
      ["Notes", bid.notes],
    ],
  );
  const worksheet = table(
    ["No.", "Condition", "Type", "Qty 1", "Unit", "Qty 2", "Unit", "Qty 3", "Unit", "Material", "Labor", "Sub", "Total"],
    rows.map((item) => [
      item.condition.number, item.condition.name, item.condition.type,
      ...qtyCells(bid, item.qty, item.condition),
      item.condition.priceMaterial, item.condition.priceLabor, item.condition.priceSub, num(item.total, bid.decimals),
    ]).concat([
      ["", "Net", "", "", "", "", "", "", "", "", "", "", num(net, bid.decimals)],
      ["", "Total with markup", "", "", "", "", "", "", "", "", "", "", num(total, bid.decimals)],
    ]),
  );
  const takeoff = table(
    ["No.", "Condition", "Folder", "Type", "Qty 1", "Unit", "Qty 2", "Unit", "Qty 3", "Unit"],
    bid.conditions.map((condition) => [condition.number, condition.name, condition.folder, condition.type, ...qtyCells(bid, all.get(condition.id), condition)]),
  );
  const pages = bid.pages.map((page) => {
    const map = quantityMap(bid, { viewId, pageId: page.id, multiplied: false });
    return `<h3>${esc(page.sheet || page.name)} · ${esc(page.name)}</h3>` + table(
      ["Condition", "Qty 1", "Unit", "Qty 2", "Unit", "Qty 3", "Unit"],
      bid.conditions
        .filter((condition) => (map.get(condition.id)?.q1 || map.get(condition.id)?.q2 || map.get(condition.id)?.q3))
        .map((condition) => [condition.name, ...qtyCells(bid, map.get(condition.id), condition)]),
    );
  }).join("");
  const zoneNames = [
    ...bid.zones.map((zone) => zone.name),
    "Outside zones",
  ];
  const zones = zoneNames.map((name) => {
    const objects = name === "Outside zones"
      ? bid.objects.filter((object) => object.viewId === viewId && !zoneFor(object, bid.zones))
      : bid.objects.filter((object) => object.viewId === viewId && zoneFor(object, bid.zones)?.name === name);
    if (!objects.length) return "";
    const map = quantityMap({ ...bid, objects }, { viewId, multiplied: true });
    return `<h3>${esc(name)}</h3>` + table(
      ["Condition", "Qty 1", "Unit", "Qty 2", "Unit", "Qty 3", "Unit"],
      bid.conditions
        .filter((condition) => (map.get(condition.id)?.q1 || map.get(condition.id)?.q2 || map.get(condition.id)?.q3))
        .map((condition) => [condition.name, ...qtyCells(bid, map.get(condition.id), condition)]),
    );
  }).join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(bid.name)}</title></head><body>
<h1>${esc(bid.name)}</h1>
<h2>Cover</h2>${cover}
<h2>Worksheet</h2>${worksheet}
<h2>Takeoff</h2>${takeoff}
<h2>By page</h2>${pages}
<h2>By zone</h2>${zones}
</body></html>`;
}
