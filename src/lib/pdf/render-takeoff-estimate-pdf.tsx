import { readFile } from "fs/promises";
import path from "path";
import type { TakeoffEstimatePdfData, TakeoffEstimatePdfLine } from "./TakeoffEstimatePdfDocument";

export type TakeoffEstimatePdfRequest = Omit<TakeoffEstimatePdfData, "logo">;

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
    lines: list(source.lines, 500, line),
    unmatched: list(source.unmatched, 200, unmatched),
    skipped: list(source.skipped, 200, skipped),
  };
}

export async function renderTakeoffEstimatePdf(data: TakeoffEstimatePdfRequest): Promise<Uint8Array> {
  const logoFile = path.join(process.cwd(), "public", "muretti-logo-print.png");
  const logoBytes = await readFile(logoFile).catch(() => {
    throw new Error("The Muretti logo could not be loaded");
  });
  const logo = `data:image/png;base64,${logoBytes.toString("base64")}`;
  const { renderToBuffer } = await import("@react-pdf/renderer");
  const { TakeoffEstimatePdfDocument } = await import("./TakeoffEstimatePdfDocument");
  const buffer = await renderToBuffer(<TakeoffEstimatePdfDocument data={{ ...data, logo }} />);
  return new Uint8Array(buffer);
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

function line(value: unknown): TakeoffEstimatePdfLine {
  if (!value || typeof value !== "object") throw new Error("A cabinet line could not be read.");
  const item = value as Record<string, unknown>;
  const qty = count(item.qty, 10_000);
  const widthIn = measure(item.widthIn);
  if (qty === null || widthIn === undefined) throw new Error("A cabinet line could not be read.");
  return {
    code: text(item.code, 40) || "—",
    name: text(item.name, 80),
    detail: text(item.detail, 80),
    widthIn,
    heightIn: measure(item.heightIn),
    depthIn: measure(item.depthIn),
    qty,
    euroEach: amount(item.euroEach, 100_000_000),
    evidence: text(item.evidence, 80),
  };
}

function unmatched(value: unknown): TakeoffEstimatePdfRequest["unmatched"][number] {
  if (!value || typeof value !== "object") throw new Error("An unpriced cabinet could not be read.");
  const item = value as Record<string, unknown>;
  const qty = count(item.qty, 10_000);
  const widthIn = measure(item.widthIn);
  if (qty === null || widthIn === undefined) throw new Error("An unpriced cabinet could not be read.");
  return { code: text(item.code, 40) || "—", widthIn, qty, reason: text(item.reason, 240) };
}

function skipped(value: unknown): TakeoffEstimatePdfRequest["skipped"][number] {
  if (!value || typeof value !== "object") throw new Error("A skipped mark could not be read.");
  const item = value as Record<string, unknown>;
  return { label: text(item.label, 160), reason: text(item.reason, 240) };
}
