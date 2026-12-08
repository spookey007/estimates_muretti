import { readFile } from "fs/promises";
import path from "path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

export type TakeoffEstimatePdfLine = {
  code: string;
  name: string;
  detail: string;
  widthIn: number;
  heightIn?: number;
  depthIn?: number;
  qty: number;
  euroEach: number;
  evidence: string;
  area?: string;
  group?: string;
};

export type TakeoffEstimatePdfRequest = {
  bidName: string;
  pageLabel: string;
  name: string;
  when: string;
  customPrompt?: string;
  groupLabel: string;
  copies: number;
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
  lines: TakeoffEstimatePdfLine[];
  unmatched: { code: string; widthIn: number; qty: number; reason: string; area?: string }[];
  skipped: { label: string; reason: string }[];
};

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN_X = 32;
const TOP = 26;
const BOTTOM = 42;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const ink = rgb(0.09, 0.196, 0.302);
const body = rgb(0.2, 0.255, 0.333);
const muted = rgb(0.361, 0.435, 0.51);
const line = rgb(0.835, 0.867, 0.902);
const paper = rgb(0.957, 0.969, 0.98);
const white = rgb(1, 1, 1);
const warnBorder = rgb(0.992, 0.729, 0.455);
const warnBg = rgb(1, 0.969, 0.929);
const warnInk = rgb(0.604, 0.204, 0.071);

type Sheet = {
  doc: PDFDocument;
  font: PDFFont;
  bold: PDFFont;
  page: PDFPage;
  pages: PDFPage[];
  y: number;
};

type CardLayout = {
  labelLines: string[];
  valueLines: string[];
  hintLines: string[];
  valueSize: number;
  height: number;
};

export function parseTakeoffEstimatePdfRequest(body: unknown): TakeoffEstimatePdfRequest {
  if (!body || typeof body !== "object") throw new Error("The estimate could not be read.");
  const source = body as Record<string, unknown>;
  const copies = count(source.copies, 500);
  if (copies === null) throw new Error("The kitchen count could not be read.");
  return {
    bidName: text(source.bidName, 120),
    pageLabel: text(source.pageLabel, 160),
    name: text(source.name, 160),
    when: text(source.when, 80),
    customPrompt: text(source.customPrompt, 2000),
    groupLabel: text(source.groupLabel, 160) || "Price group",
    copies,
    volumeM3: amount(source.volumeM3, 100_000),
    euro: amount(source.euro, 100_000_000),
    markedUpUsd: amount(source.markedUpUsd, 100_000_000),
    transportUsd: amount(source.transportUsd, 100_000_000),
    proposalUsd: amount(source.proposalUsd, 100_000_000),
    installedUsd: amount(source.installedUsd, 100_000_000),
    shopDrawingsUsd: amount(source.shopDrawingsUsd, 100_000_000),
    fieldMeasurementsUsd: amount(source.fieldMeasurementsUsd, 100_000_000),
    samplesUsd: amount(source.samplesUsd, 100_000_000),
    materialsUsd: amount(source.materialsUsd, 100_000_000),
    fabricationUsd: amount(source.fabricationUsd, 100_000_000),
    distributionUsd: amount(source.distributionUsd, 100_000_000),
    installationUsd: amount(source.installationUsd, 100_000_000),
    punchListUsd: amount(source.punchListUsd, 100_000_000),
    lines: list(source.lines, 500, cabinetLine),
    unmatched: list(source.unmatched, 200, unmatched),
    skipped: list(source.skipped, 200, skipped),
  };
}

export async function renderTakeoffEstimatePdf(data: TakeoffEstimatePdfRequest): Promise<Uint8Array> {
  const logoFile = path.join(process.cwd(), "public", "muretti-logo-print.png");
  const logoBytes = await readFile(logoFile).catch(() => {
    throw new Error("The Muretti logo could not be loaded");
  });
  const doc = await PDFDocument.create();
  doc.setTitle(`${data.bidName || "Estimate"} kitchen estimate`);
  doc.setAuthor("Muretti");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(logoBytes);
  const sheet = openSheet(doc, font, bold);
  drawHeader(sheet, logo, data);
  drawInfo(sheet, data);
  drawTotals(sheet, data);
  if (data.customPrompt) drawNote(sheet, `Instructions: ${data.customPrompt}`);
  drawTable(sheet, data);
  drawNotPriced(sheet, data);
  drawBreakdown(sheet, data);
  drawFine(sheet, data);
  stampFooters(sheet, data.bidName);
  return doc.save();
}

function openSheet(doc: PDFDocument, font: PDFFont, bold: PDFFont): Sheet {
  const sheet: Sheet = { doc, font, bold, page: undefined as unknown as PDFPage, pages: [], y: 0 };
  addPage(sheet);
  return sheet;
}

function addPage(sheet: Sheet) {
  sheet.page = sheet.doc.addPage([PAGE_W, PAGE_H]);
  sheet.pages.push(sheet.page);
  sheet.page.drawRectangle({ x: 0, y: PAGE_H - 5, width: PAGE_W, height: 5, color: ink });
  sheet.y = PAGE_H - TOP;
}

function need(sheet: Sheet, height: number) {
  if (sheet.y - height < BOTTOM) addPage(sheet);
}

function drawHeader(sheet: Sheet, logo: PDFImage, data: TakeoffEstimatePdfRequest) {
  const logoW = 132;
  const logoH = logoW * (logo.height / logo.width);
  sheet.page.drawImage(logo, { x: MARGIN_X, y: sheet.y - logoH, width: logoW, height: logoH });
  const right = PAGE_W - MARGIN_X;
  const title = data.name || data.pageLabel || "Kitchen estimate";
  const titleLines = wrap(title, sheet.bold, 13, 240).slice(0, 4);
  drawRight(sheet, "KITCHEN ESTIMATE", right, sheet.y - 9, 8, sheet.font, muted);
  titleLines.forEach((row, index) => drawRight(sheet, row, right, sheet.y - 26 - index * 15, 13, sheet.bold, ink));
  const subY = sheet.y - 26 - titleLines.length * 15;
  drawRight(sheet, data.when || "Prepared today", right, subY, 8, sheet.font, muted);
  sheet.y -= Math.max(logoH, 26 + titleLines.length * 15 + 12) + 8;
  sheet.page.drawLine({
    start: { x: MARGIN_X, y: sheet.y },
    end: { x: right, y: sheet.y },
    thickness: 1,
    color: ink,
  });
  sheet.y -= 12;
}

function drawInfo(sheet: Sheet, data: TakeoffEstimatePdfRequest) {
  const kitchens = kitchenLabel(data.copies);
  const gap = 8;
  const widths = [148, CONTENT_W - 148 - 128 - gap * 2, 128];
  const cards = [
    { label: "Bid", value: data.bidName || "Estimate", hint: data.pageLabel || "Open page" },
    { label: "Price group", value: data.groupLabel, hint: "" },
    { label: "Quantity", value: kitchens, hint: `${data.volumeM3.toFixed(3)} m3 each` },
  ];
  const layouts = cards.map((card, index) => layoutCard(sheet, card.label, card.value, card.hint, widths[index], false));
  const height = Math.max(...layouts.map((layout) => layout.height));
  need(sheet, height + 10);
  let x = MARGIN_X;
  cards.forEach((card, index) => {
    drawCard(sheet, x, sheet.y, widths[index], height, layouts[index], false);
    x += widths[index] + gap;
  });
  sheet.y -= height + 10;
}

function drawTotals(sheet: Sheet, data: TakeoffEstimatePdfRequest) {
  const kitchens = kitchenLabel(data.copies);
  const gap = 8;
  const width = (CONTENT_W - gap) / 2;
  const cards = [
    { label: "Proposal", value: money(data.proposalUsd, "USD"), hint: `Cabinets plus shipping for ${kitchens}`, filled: true },
    { label: "With installation", value: money(data.installedUsd, "USD"), hint: "Adds distribution, installation, and punch list", filled: false },
  ];
  const layouts = cards.map((card) => layoutCard(sheet, card.label, card.value, card.hint, width, true));
  const height = Math.max(...layouts.map((layout) => layout.height));
  need(sheet, height + 12);
  cards.forEach((card, index) => {
    drawCard(sheet, MARGIN_X + index * (width + gap), sheet.y, width, height, layouts[index], card.filled);
  });
  sheet.y -= height + 12;
}

function layoutCard(sheet: Sheet, label: string, value: string, hint: string, width: number, large: boolean): CardLayout {
  const inner = Math.max(24, width - 16);
  const labelLines = wrap(label.toUpperCase(), sheet.bold, 7, inner);
  const valueSize = large ? 14 : 9;
  const valueLines = wrap(value, sheet.bold, valueSize, inner);
  const hintLines = hint ? wrap(hint, sheet.font, 7.5, inner) : [];
  const valueStep = valueSize + 3;
  const afterValue = 28 + Math.max(0, labelLines.length - 1) * 9 + valueLines.length * valueStep;
  const height = hintLines.length > 0 ? afterValue + hintLines.length * 10 + 8 : afterValue + 6;
  return { labelLines, valueLines, hintLines, valueSize, height };
}

function drawCard(sheet: Sheet, x: number, top: number, width: number, height: number, layout: CardLayout, filled: boolean) {
  sheet.page.drawRectangle({
    x,
    y: top - height,
    width,
    height,
    color: filled ? ink : white,
    borderColor: filled ? ink : line,
    borderWidth: filled ? 0 : 1,
  });
  const labelColor = filled ? rgb(0.835, 0.867, 0.902) : muted;
  const valueColor = filled ? white : ink;
  const hintColor = filled ? rgb(0.835, 0.867, 0.902) : body;
  const labelLines = layout.labelLines;
  labelLines.forEach((row, index) => {
    sheet.page.drawText(row, { x: x + 8, y: top - 12 - index * 9, size: 7, font: sheet.bold, color: labelColor });
  });
  const valueTop = top - 28 - Math.max(0, labelLines.length - 1) * 9;
  layout.valueLines.forEach((row, index) => {
    sheet.page.drawText(row, { x: x + 8, y: valueTop - index * (layout.valueSize + 3), size: layout.valueSize, font: sheet.bold, color: valueColor });
  });
  const hintTop = valueTop - layout.valueLines.length * (layout.valueSize + 3) - 1;
  layout.hintLines.forEach((row, index) => {
    sheet.page.drawText(row, { x: x + 8, y: hintTop - index * 10, size: 7.5, font: sheet.font, color: hintColor });
  });
}

function drawNote(sheet: Sheet, message: string) {
  const rows = wrap(message, sheet.font, 8, CONTENT_W - 20);
  const height = 12 + rows.length * 12 + 4;
  need(sheet, height + 10);
  sheet.page.drawRectangle({ x: MARGIN_X, y: sheet.y - height, width: CONTENT_W, height, color: paper, borderColor: line, borderWidth: 1 });
  rows.forEach((row, index) => {
    sheet.page.drawText(row, { x: MARGIN_X + 10, y: sheet.y - 16 - index * 12, size: 8, font: sheet.font, color: body });
  });
  sheet.y -= height + 10;
}

function drawTable(sheet: Sheet, data: TakeoffEstimatePdfRequest) {
  const lines = data.lines;
  const groups = groupLines(lines);
  const named = groups.some((group) => group.area);
  if (!named) {
    drawAreaTitle(sheet, "Cabinets on this page", "");
    paintRows(sheet, lines);
    return;
  }
  groups.forEach((group) => {
    const totals = areaShare(group.lines, lines, data);
    const groupsLabel = [...new Set(group.lines.map((line) => line.group || "").filter(Boolean))].join(", ");
    const price = data.copies > 1
      ? `${money(totals.markedUpUsd * data.copies, "USD")} for ${kitchenLabel(data.copies)}, ${money(totals.markedUpUsd, "USD")} each, before shipping`
      : `${money(totals.markedUpUsd, "USD")} before shipping`;
    const hint = [groupsLabel ? `Price group ${groupsLabel}` : "", `Catalog ${money(totals.euro, "EUR")}`, price].filter(Boolean).join(" - ");
    drawAreaTitle(sheet, group.area, hint);
    paintRows(sheet, group.lines);
  });
}

function groupLines(lines: TakeoffEstimatePdfLine[]): { area: string; lines: TakeoffEstimatePdfLine[] }[] {
  const groups: { area: string; lines: TakeoffEstimatePdfLine[] }[] = [];
  for (const line of lines) {
    const area = line.area || "";
    const last = groups[groups.length - 1];
    if (last && last.area === area) last.lines.push(line);
    else groups.push({ area, lines: [line] });
  }
  return groups;
}

function areaShare(subset: TakeoffEstimatePdfLine[], all: TakeoffEstimatePdfLine[], data: TakeoffEstimatePdfRequest) {
  const raw = (rows: TakeoffEstimatePdfLine[]) => rows.reduce((sum, line) => sum + line.euroEach * line.qty, 0);
  const share = raw(all) > 0 ? raw(subset) / raw(all) : 0;
  return { euro: data.euro * share, markedUpUsd: data.markedUpUsd * share };
}

function drawAreaTitle(sheet: Sheet, title: string, hint: string) {
  const titleLines = wrap(title, sheet.bold, 11, CONTENT_W);
  const hintLines = hint ? wrap(hint, sheet.font, 8, CONTENT_W) : [];
  const height = 6 + titleLines.length * 14 + hintLines.length * 11 + 4;
  need(sheet, height + 28);
  titleLines.forEach((row, index) => {
    sheet.page.drawText(row, { x: MARGIN_X, y: sheet.y - 12 - index * 14, size: 11, font: sheet.bold, color: ink });
  });
  hintLines.forEach((row, index) => {
    sheet.page.drawText(row, { x: MARGIN_X, y: sheet.y - 14 - titleLines.length * 14 - index * 11, size: 8, font: sheet.font, color: body });
  });
  sheet.y -= height;
}

function paintRows(sheet: Sheet, lines: TakeoffEstimatePdfLine[]) {
  const widths = columnWidths([36, 46, 108, 164, 112, 82]);
  paintHeader(sheet, widths);
  if (lines.length === 0) {
    need(sheet, 22);
    sheet.page.drawRectangle({ x: MARGIN_X, y: sheet.y - 22, width: CONTENT_W, height: 22, borderColor: line, borderWidth: 1 });
    sheet.page.drawText("No cabinet on this page matched the catalog.", { x: MARGIN_X + 8, y: sheet.y - 14, size: 8, font: sheet.font, color: muted });
    sheet.y -= 28;
    return;
  }
  lines.forEach((item, index) => {
    const cells = [
      String(item.qty),
      item.code,
      sizeOf(item),
      [item.name || "Cabinet", item.detail].filter(Boolean).join(" - "),
      item.evidence || "-",
      money(item.euroEach, "EUR"),
    ];
    const wrapped = cells.map((cell, cellIndex) => wrapCell(cell, cellIndex === 0 || cellIndex === 1 ? sheet.bold : sheet.font, 8, widths[cellIndex] - 12));
    const rowHeight = Math.max(...wrapped.map((rows) => rows.length), 1) * 11 + 10;
    if (sheet.y - rowHeight < BOTTOM) {
      addPage(sheet);
      paintHeader(sheet, widths);
    }
    const top = sheet.y;
    sheet.page.drawRectangle({
      x: MARGIN_X,
      y: top - rowHeight,
      width: CONTENT_W,
      height: rowHeight,
      color: index % 2 === 1 ? paper : white,
      borderColor: line,
      borderWidth: 0.6,
    });
    let x = MARGIN_X;
    wrapped.forEach((rows, cellIndex) => {
      const alignRight = cellIndex === 5;
      rows.forEach((row, rowIndex) => {
        const textWidth = (cellIndex === 0 || cellIndex === 1 ? sheet.bold : sheet.font).widthOfTextAtSize(row, 8);
        const textX = alignRight ? x + widths[cellIndex] - 6 - textWidth : x + 6;
        sheet.page.drawText(row, {
          x: textX,
          y: top - 14 - rowIndex * 11,
          size: 8,
          font: cellIndex === 0 || cellIndex === 1 ? sheet.bold : sheet.font,
          color: cellIndex <= 1 ? ink : body,
        });
      });
      x += widths[cellIndex];
    });
    sheet.y -= rowHeight;
  });
  sheet.y -= 10;
}

function paintHeader(sheet: Sheet, widths: number[]) {
  const height = 16;
  need(sheet, height);
  sheet.page.drawRectangle({ x: MARGIN_X, y: sheet.y - height, width: CONTENT_W, height, color: ink });
  const labels = ["Qty", "Code", "W x H x D", "Cabinet", "Read", "Catalog"];
  let x = MARGIN_X;
  labels.forEach((label, index) => {
    const safe = pdfSafe(label).toUpperCase();
    const textX = index === 5 ? x + widths[index] - 6 - sheet.bold.widthOfTextAtSize(safe, 7) : x + 6;
    sheet.page.drawText(safe, { x: textX, y: sheet.y - 11, size: 7, font: sheet.bold, color: white });
    x += widths[index];
  });
  sheet.y -= height;
}

function drawNotPriced(sheet: Sheet, data: TakeoffEstimatePdfRequest) {
  const rows = [
    ...data.unmatched.map((item) => `${item.area ? `${item.area}: ` : ""}${item.qty} x ${item.code}, ${item.widthIn} in wide. ${item.reason}`),
    ...data.skipped.map((item) => `${item.label}. ${item.reason}`),
  ].filter((row) => row.trim() !== ".");
  if (rows.length === 0) return;
  const blocks = rows.flatMap((row) => wrap(row, sheet.font, 8, CONTENT_W - 20));
  drawSectionBox(sheet, "Not priced", blocks, warnBorder, warnBg, warnInk);
}

function drawBreakdown(sheet: Sheet, data: TakeoffEstimatePdfRequest) {
  need(sheet, 24);
  sheet.page.drawText("ONE KITCHEN", { x: MARGIN_X, y: sheet.y - 10, size: 9, font: sheet.bold, color: ink });
  sheet.y -= 16;
  const rows: [string, string][] = [
    ["Catalog euro, after 6%", money(data.euro, "EUR")],
    ["Marked-up cabinet price", money(data.markedUpUsd, "USD")],
    ["Shipping share", money(data.transportUsd, "USD")],
    ["Shop drawings", money(data.shopDrawingsUsd, "USD")],
    ["Field measurements", money(data.fieldMeasurementsUsd, "USD")],
    ["Samples", money(data.samplesUsd, "USD")],
    ["Materials in hand", money(data.materialsUsd, "USD")],
    ["Fabrication", money(data.fabricationUsd, "USD")],
    ["Distribution", money(data.distributionUsd, "USD")],
    ["Installation", money(data.installationUsd, "USD")],
    ["Punch list", money(data.punchListUsd, "USD")],
  ];
  rows.forEach((row) => {
    const height = 16;
    if (sheet.y - height < BOTTOM) addPage(sheet);
    sheet.page.drawRectangle({
      x: MARGIN_X,
      y: sheet.y - height,
      width: CONTENT_W,
      height,
      borderColor: line,
      borderWidth: 0.6,
    });
    sheet.page.drawText(pdfSafe(row[0]), { x: MARGIN_X + 8, y: sheet.y - 11, size: 8, font: sheet.font, color: body });
    drawRight(sheet, row[1], PAGE_W - MARGIN_X - 8, sheet.y - 11, 8, sheet.bold, ink);
    sheet.y -= height;
  });
  sheet.y -= 8;
}

function drawFine(sheet: Sheet, data: TakeoffEstimatePdfRequest) {
  const kitchens = kitchenLabel(data.copies);
  const prefix = data.copies > 1 ? `The lines above are for one kitchen. The proposal and the installed total are for ${kitchens}. ` : "";
  const message = `${prefix}Catalog amounts are euro per cabinet. The 6% adjustment, the 20% markup, and the 1.11 exchange rate follow the price workbook. Shipping is this kitchen's share of the shipment. This sheet prices the measured page only.`;
  const rows = wrap(message, sheet.font, 7.5, CONTENT_W);
  const height = rows.length * 10 + 4;
  need(sheet, height);
  rows.forEach((row, index) => {
    sheet.page.drawText(row, { x: MARGIN_X, y: sheet.y - 8 - index * 10, size: 7.5, font: sheet.font, color: muted });
  });
  sheet.y -= height;
}

function drawSectionBox(sheet: Sheet, title: string, rows: string[], border: ReturnType<typeof rgb>, background: ReturnType<typeof rgb>, color: ReturnType<typeof rgb>) {
  let pending = rows;
  let titled = false;
  while (pending.length > 0) {
    const room = sheet.y - BOTTOM;
    const capacity = Math.floor((room - 26) / 12);
    if (capacity < 1 || room < 40) {
      addPage(sheet);
      continue;
    }
    const chunk = pending.slice(0, capacity);
    pending = pending.slice(chunk.length);
    const height = 26 + chunk.length * 12;
    sheet.page.drawRectangle({
      x: MARGIN_X,
      y: sheet.y - height,
      width: CONTENT_W,
      height,
      color: background,
      borderColor: border,
      borderWidth: 1,
    });
    sheet.page.drawText(pdfSafe(titled ? `${title} continued` : title), { x: MARGIN_X + 10, y: sheet.y - 14, size: 8, font: sheet.bold, color });
    chunk.forEach((row, index) => {
      sheet.page.drawText(row, { x: MARGIN_X + 10, y: sheet.y - 28 - index * 12, size: 8, font: sheet.font, color });
    });
    sheet.y -= height + 8;
    titled = true;
  }
}

function stampFooters(sheet: Sheet, bidName: string) {
  const total = sheet.pages.length;
  sheet.pages.forEach((page, index) => {
    const y = 22;
    const pageLabel = `Page ${index + 1} of ${total}`;
    const pageWidth = sheet.font.widthOfTextAtSize(pageLabel, 7);
    const label = fitWidth(pdfSafe(`Muretti - Kitchen estimate - ${bidName || "Bid"}`), sheet.font, 7, CONTENT_W - pageWidth - 16);
    page.drawLine({ start: { x: MARGIN_X, y: y + 12 }, end: { x: PAGE_W - MARGIN_X, y: y + 12 }, thickness: 0.6, color: line });
    page.drawText(label, { x: MARGIN_X, y, size: 7, font: sheet.font, color: muted });
    page.drawText(pageLabel, { x: PAGE_W - MARGIN_X - pageWidth, y, size: 7, font: sheet.font, color: muted });
  });
}

function drawRight(sheet: Sheet, text: string, right: number, y: number, size: number, font: PDFFont, color: ReturnType<typeof rgb>) {
  const safe = pdfSafe(text);
  const width = font.widthOfTextAtSize(safe, size);
  sheet.page.drawText(safe, { x: right - width, y, size, font, color });
}

function columnWidths(preferred: number[]): number[] {
  const total = preferred.reduce((sum, width) => sum + width, 0);
  const widths = preferred.map((width) => Math.floor((CONTENT_W * width) / total));
  widths[widths.length - 1] += CONTENT_W - widths.reduce((sum, width) => sum + width, 0);
  return widths;
}

function kitchenLabel(copies: number): string {
  return `${copies} ${copies === 1 ? "kitchen" : "kitchens"}`;
}

function money(amountValue: number, currency: "USD" | "EUR"): string {
  const formatted = amountValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency === "EUR" ? `EUR ${formatted}` : `$${formatted}`;
}

function sizeOf(item: TakeoffEstimatePdfLine): string {
  const parts = [String(item.widthIn)];
  if (item.heightIn) parts.push(String(item.heightIn));
  if (item.depthIn) parts.push(String(item.depthIn));
  return parts.join(" x ");
}

function wrapCell(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const parts = pdfSafe(value).split(/\s*;\s*/).filter(Boolean);
  if (parts.length <= 1) return wrap(value, font, size, maxWidth);
  return parts.flatMap((part, index) => wrap(index < parts.length - 1 ? `${part};` : part, font, size, maxWidth));
}

function wrap(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const limit = Math.max(12, maxWidth);
  const words = pdfSafe(value).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    for (const piece of breakWord(word, font, size, limit)) {
      const next = current ? `${current} ${piece}` : piece;
      if (font.widthOfTextAtSize(next, size) <= limit) {
        current = next;
        continue;
      }
      if (current) lines.push(current);
      current = piece;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function breakWord(word: string, font: PDFFont, size: number, maxWidth: number): string[] {
  if (font.widthOfTextAtSize(word, size) <= maxWidth) return [word];
  const pieces: string[] = [];
  let rest = word;
  while (rest) {
    if (font.widthOfTextAtSize(rest, size) <= maxWidth) {
      pieces.push(rest);
      break;
    }
    let fit = 1;
    while (fit < rest.length && font.widthOfTextAtSize(rest.slice(0, fit + 1), size) <= maxWidth) fit += 1;
    const slice = rest.slice(0, fit);
    const soft = Math.max(slice.lastIndexOf("-"), slice.lastIndexOf("/"));
    const cut = soft > 2 ? soft + 1 : Math.max(1, fit);
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return pieces;
}

function fitWidth(value: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(value, size) <= maxWidth) return value;
  let next = value;
  while (next.length > 4 && font.widthOfTextAtSize(`${next}...`, size) > maxWidth) next = next.slice(0, -1);
  return `${next.trimEnd()}...`;
}

function pdfSafe(value: string): string {
  return value
    .replace(/[\u00B7\u2022]/g, " - ")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, "\"")
    .replace(/\u00D7/g, "x")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function amount(value: unknown, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > max) throw new Error("A total on this estimate could not be read.");
  return number;
}

function count(value: unknown, max: number): number | null {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.max(1, Math.min(max, Math.round(number)));
}

function measure(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1000) throw new Error("A cabinet size could not be read.");
  return number;
}

function list<T>(value: unknown, max: number, read: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new Error("The cabinet list could not be read.");
  if (value.length > max) throw new Error("This estimate has too many lines to print.");
  return value.map(read);
}

function cabinetLine(value: unknown): TakeoffEstimatePdfLine {
  if (!value || typeof value !== "object") throw new Error("A cabinet line could not be read.");
  const item = value as Record<string, unknown>;
  const qty = count(item.qty, 10_000);
  const widthIn = measure(item.widthIn);
  if (qty === null || widthIn === undefined) throw new Error("A cabinet line could not be read.");
  return {
    code: text(item.code, 40) || "-",
    name: text(item.name, 160),
    detail: text(item.detail, 160),
    widthIn,
    heightIn: measure(item.heightIn),
    depthIn: measure(item.depthIn),
    qty,
    euroEach: amount(item.euroEach, 100_000_000),
    evidence: text(item.evidence, 240),
    area: text(item.area, 80),
    group: text(item.group, 40),
  };
}

function unmatched(value: unknown): TakeoffEstimatePdfRequest["unmatched"][number] {
  if (!value || typeof value !== "object") throw new Error("An unpriced cabinet could not be read.");
  const item = value as Record<string, unknown>;
  const qty = count(item.qty, 10_000);
  const widthIn = measure(item.widthIn);
  if (qty === null || widthIn === undefined) throw new Error("An unpriced cabinet could not be read.");
  return { code: text(item.code, 40) || "-", widthIn, qty, reason: text(item.reason, 240), area: text(item.area, 80) };
}

function skipped(value: unknown): TakeoffEstimatePdfRequest["skipped"][number] {
  if (!value || typeof value !== "object") throw new Error("A skipped mark could not be read.");
  const item = value as Record<string, unknown>;
  return { label: text(item.label, 160), reason: text(item.reason, 240) };
}
