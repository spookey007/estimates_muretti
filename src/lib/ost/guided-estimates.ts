import { query } from "@/lib/db/client";
import { completeVisionText } from "@/lib/ost/ai-jobs";
import { loadPriceBook } from "@/lib/ost/price-book-store";
import {
  buildScopePrompt,
  buildStudyPrompt,
  cleanGroups,
  emptyPayload,
  parsePageStudy,
  priceScopes,
  scopeItemsFromRead,
  type EstimateScope,
  type GuidedPayload,
  type ScopeItem,
} from "@/ost/estimate-guide";
import type { PriceFamily } from "@/ost/price-book";

export type GuidedEstimate = {
  id: string;
  bidId: string;
  pageId: string;
  pageLabel: string;
  name: string;
  status: "idle" | "running" | "ready" | "failed";
  activeStep: string;
  error: string;
  payload: GuidedPayload;
  updatedAt: string;
};

type EstimateRow = {
  id: string;
  user_id: string;
  bid_id: string;
  page_id: string;
  page_label: string;
  name: string;
  payload: GuidedPayload | null;
  active_step: string;
  status: GuidedEstimate["status"];
  error: string;
  updated_at: Date | string;
};

const visibleToUser = `(
  user_id = $1
  OR EXISTS (
    SELECT 1
    FROM ost_documents d, jsonb_array_elements(COALESCE(d.payload->'bids', '[]'::jsonb)) AS bid
    WHERE d.user_id = $1 AND bid->>'id' = ost_estimates.bid_id
  )
)`;

const globalJobs = globalThis as { __ostGuidedEstimates?: Map<string, Promise<void>> };
const jobs = globalJobs.__ostGuidedEstimates ?? new Map<string, Promise<void>>();
globalJobs.__ostGuidedEstimates = jobs;

export async function listGuidedEstimates(userId: string, bidId: string): Promise<GuidedEstimate[]> {
  await failStale(userId);
  const found = await query<EstimateRow>(
    `SELECT id, user_id, bid_id, page_id, page_label, name, payload, active_step, status, error, updated_at
     FROM ost_estimates
     WHERE bid_id = $2 AND ${visibleToUser}
     ORDER BY updated_at DESC
     LIMIT 40`,
    [userId, bidId],
  );
  return found.rows.map(toEstimate);
}

export async function getGuidedEstimate(userId: string, id: string): Promise<GuidedEstimate | null> {
  await failStale(userId);
  const found = await query<EstimateRow>(
    `SELECT id, user_id, bid_id, page_id, page_label, name, payload, active_step, status, error, updated_at
     FROM ost_estimates
     WHERE id = $2 AND ${visibleToUser}`,
    [userId, id],
  );
  return found.rows[0] ? toEstimate(found.rows[0]) : null;
}

export async function startStudy(input: {
  userId: string;
  id?: string;
  bidId: string;
  pageId: string;
  pageLabel: string;
  name: string;
  note: string;
  family: PriceFamily;
  images: string[];
}): Promise<{ estimate: GuidedEstimate; work: Promise<void> }> {
  const existing = input.id ? await visible(input.userId, input.id) : null;
  if (existing?.status === "running") throw new Error("A step is already running on this estimate.");
  const payload = existing ? readPayload(existing.payload, input.family) : emptyPayload(input.family);
  payload.note = input.note.slice(0, 2000);
  payload.family = input.family;
  payload.price = null;
  const name = (input.name || existing?.name || "Estimate").slice(0, 80);
  const saved = existing
    ? await writeRow(existing.id, existing.user_id, { name, payload, activeStep: "study", status: "running", error: "" })
    : await insertRow(input, name, payload);
  const ownerId = existing?.user_id || input.userId;
  const work = finishStudy({ id: saved.id, userId: ownerId, pageLabel: input.pageLabel || saved.pageLabel, note: payload.note, images: input.images })
    .finally(() => jobs.delete(saved.id));
  jobs.set(saved.id, work);
  return { estimate: saved, work };
}

export async function startScope(input: {
  userId: string;
  id: string;
  scope: EstimateScope;
  images: string[];
  rerun: boolean;
}): Promise<{ estimate: GuidedEstimate; work: Promise<void> }> {
  const row = await visible(input.userId, input.id);
  if (!row) throw new Error("That estimate could not be found.");
  if (row.status === "running") throw new Error("A step is already running on this estimate.");
  const payload = readPayload(row.payload, "kitchen");
  if (!payload.study) throw new Error("Study this page before reading an area.");
  const scopes = payload.scopes.filter((scope) => scope.id !== input.scope.id);
  if (!input.rerun && scopes.length >= 24) throw new Error("This estimate already has 24 areas.");
  const scope: EstimateScope = { ...input.scope, status: "empty", error: "", items: [], skipped: [] };
  payload.scopes = input.rerun ? payload.scopes.map((item) => item.id === scope.id ? scope : item) : scopes.concat(scope);
  payload.price = null;
  const saved = await writeRow(row.id, row.user_id, { payload, activeStep: `scope:${scope.id}`, status: "running", error: "" });
  const work = finishScope({ id: saved.id, userId: row.user_id, scopeId: scope.id, images: input.images })
    .finally(() => jobs.delete(saved.id));
  jobs.set(saved.id, work);
  return { estimate: saved, work };
}

export async function updateEstimateDraft(input: {
  userId: string;
  id: string;
  name?: string;
  copies?: number;
  transportUsd?: number;
  scopes?: EstimateScope[];
  removeScopeId?: string;
}): Promise<GuidedEstimate> {
  const row = await visible(input.userId, input.id);
  if (!row) throw new Error("That estimate could not be found.");
  if (row.status === "running") throw new Error("Wait for the current step to finish.");
  const payload = readPayload(row.payload, "kitchen");
  if (input.copies != null) payload.copies = Math.max(1, Math.min(500, Math.round(input.copies)));
  if (input.transportUsd != null) payload.transportUsd = Math.max(0, Math.min(100_000_000, input.transportUsd));
  if (input.scopes) payload.scopes = mergeScopeEdits(payload.scopes, input.scopes);
  if (input.removeScopeId) payload.scopes = payload.scopes.filter((scope) => scope.id !== input.removeScopeId);
  if (input.copies != null || input.transportUsd != null || input.scopes || input.removeScopeId) payload.price = null;
  return writeRow(row.id, row.user_id, { name: input.name?.slice(0, 80), payload, status: row.status === "idle" ? "idle" : "ready", error: "" });
}

export async function priceEstimate(userId: string, id: string, draft: { name?: string; copies?: number; transportUsd?: number; scopes?: EstimateScope[] }): Promise<GuidedEstimate> {
  const saved = await updateEstimateDraft({ userId, id, ...draft });
  const catalog = await loadPriceBook();
  const payload = readPayload(saved.payload, "kitchen");
  payload.price = priceScopes(catalog.items, payload);
  const ownerId = (await visible(userId, saved.id))?.user_id || userId;
  return writeRow(saved.id, ownerId, { payload, activeStep: "price", status: "ready", error: "" });
}

async function finishStudy(input: { id: string; userId: string; pageLabel: string; note: string; images: string[] }) {
  const beat = heartbeat(input.id, input.userId);
  try {
    const row = await visible(input.userId, input.id);
    if (!row) return;
    const payload = readPayload(row.payload, "kitchen");
    const catalog = await loadPriceBook();
    const codes = [...new Set(catalog.items.filter((item) => item.family === payload.family).map((item) => item.code))].sort();
    const prompts = buildStudyPrompt(input.pageLabel, input.note, codes, input.images.length);
    console.log(`[ost-estimate] study ${input.id} in ${input.images.length} parts`);
    const raw = await completeVisionText(prompts.system, prompts.user, input.images);
    const study = parsePageStudy(raw);
    payload.study = study;
    await writeRow(input.id, row.user_id, { payload, activeStep: "", status: "ready", error: "" });
    console.log(`[ost-estimate] study ready ${input.id}`);
  } catch (error) {
    const message = estimateError(error);
    console.error(`[ost-estimate] study failed ${input.id}: ${message.slice(0, 180)}`);
    await query(
      `UPDATE ost_estimates SET status = 'failed', error = $3, active_step = 'study', updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status = 'running'`,
      [input.id, input.userId, message.slice(0, 180)],
    );
  } finally {
    clearInterval(beat);
  }
}

async function finishScope(input: { id: string; userId: string; scopeId: string; images: string[] }) {
  const beat = heartbeat(input.id, input.userId);
  try {
    const row = await visible(input.userId, input.id);
    if (!row) return;
    const payload = readPayload(row.payload, "kitchen");
    const scope = payload.scopes.find((item) => item.id === input.scopeId);
    if (!scope) return;
    const prompts = buildScopePrompt({ pageLabel: row.page_label, study: payload.study, scope, parts: input.images.length });
    console.log(`[ost-estimate] scope ${input.id} ${scope.name} in ${input.images.length} parts`);
    const raw = await completeVisionText(prompts.system, prompts.user, input.images);
    const read = scopeItemsFromRead(raw, scope.groups, scope.include);
    const current = await visible(input.userId, input.id);
    if (!current) return;
    const next = readPayload(current.payload, payload.family);
    next.scopes = next.scopes.map((item) => item.id === scope.id ? {
      ...item,
      name: item.name || read.name || item.name,
      status: "ready",
      error: "",
      items: read.items,
      skipped: read.skipped,
    } : item);
    next.price = null;
    await writeRow(input.id, input.userId, { payload: next, activeStep: "", status: "ready", error: "" });
    console.log(`[ost-estimate] scope ready ${input.id}`);
  } catch (error) {
    const message = estimateError(error);
    console.error(`[ost-estimate] scope failed ${input.id}: ${message.slice(0, 180)}`);
    const row = await visible(input.userId, input.id);
    if (!row) return;
    const payload = readPayload(row.payload, "kitchen");
    payload.scopes = payload.scopes.map((item) => item.id === input.scopeId ? { ...item, status: "failed", error: message.slice(0, 180) } : item);
    await writeRow(input.id, input.userId, { payload, activeStep: `scope:${input.scopeId}`, status: "failed", error: message.slice(0, 180) });
  } finally {
    clearInterval(beat);
  }
}

function heartbeat(id: string, userId: string) {
  return setInterval(() => {
    void query(
      `UPDATE ost_estimates SET updated_at = NOW() WHERE id = $1 AND user_id = $2 AND status = 'running'`,
      [id, userId],
    ).catch(() => undefined);
  }, 15000);
}

async function failStale(userId: string) {
  await query(
    `UPDATE ost_estimates
     SET status = 'failed', error = 'This step stopped before a result came back. Run that step again.', updated_at = NOW()
     WHERE status = 'running' AND updated_at < NOW() - INTERVAL '8 minutes' AND ${visibleToUser}`,
    [userId],
  );
}

async function visible(userId: string, id: string): Promise<EstimateRow | null> {
  const found = await query<EstimateRow>(
    `SELECT id, user_id, bid_id, page_id, page_label, name, payload, active_step, status, error, updated_at
     FROM ost_estimates WHERE id = $2 AND ${visibleToUser}`,
    [userId, id],
  );
  return found.rows[0] ?? null;
}

async function insertRow(input: { userId: string; bidId: string; pageId: string; pageLabel: string }, name: string, payload: GuidedPayload): Promise<GuidedEstimate> {
  const inserted = await query<EstimateRow>(
    `INSERT INTO ost_estimates (user_id, bid_id, page_id, page_label, name, payload, active_step, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'study', 'running')
     RETURNING id, user_id, bid_id, page_id, page_label, name, payload, active_step, status, error, updated_at`,
    [input.userId, input.bidId, input.pageId, input.pageLabel.slice(0, 160), name, JSON.stringify(payload)],
  );
  return toEstimate(inserted.rows[0]);
}

async function writeRow(id: string, userId: string, patch: { name?: string; payload?: GuidedPayload; activeStep?: string; status?: GuidedEstimate["status"]; error?: string }): Promise<GuidedEstimate> {
  const updated = await query<EstimateRow>(
    `UPDATE ost_estimates
     SET name = COALESCE($3, name),
         payload = COALESCE($4::jsonb, payload),
         active_step = COALESCE($5, active_step),
         status = COALESCE($6, status),
         error = COALESCE($7, error),
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING id, user_id, bid_id, page_id, page_label, name, payload, active_step, status, error, updated_at`,
    [id, userId, patch.name ?? null, patch.payload ? JSON.stringify(patch.payload) : null, patch.activeStep ?? null, patch.status ?? null, patch.error ?? null],
  );
  if (!updated.rows[0]) throw new Error("That estimate could not be saved.");
  return toEstimate(updated.rows[0]);
}

function mergeScopeEdits(stored: EstimateScope[], edited: EstimateScope[]): EstimateScope[] {
  return stored.map((scope) => {
    const next = edited.find((item) => item && item.id === scope.id);
    if (!next) return scope;
    const groups = cleanGroups(next.groups);
    const include = cleanGroups(next.include).filter((group) => groups.includes(group));
    return {
      ...scope,
      name: clip(next.name, 80) || scope.name,
      instruction: clip(next.instruction, 2000),
      groups,
      include: include.length ? include : groups.slice(0, 1),
      items: scope.items.map((item, index) => editItem(item, next.items?.[index], groups)),
    };
  });
}

function editItem(item: ScopeItem, edited: ScopeItem | undefined, fallbackGroups: string[]): ScopeItem {
  const groups = cleanGroups(edited?.groups?.length ? edited.groups : fallbackGroups);
  const include = cleanGroups(edited?.include).filter((group) => groups.includes(group));
  return { ...item, groups, include: include.length ? include : groups.slice(0, 1) };
}

function readPayload(value: GuidedPayload | null, family: PriceFamily): GuidedPayload {
  const payload = value && typeof value === "object" ? value : emptyPayload(family);
  return {
    copies: Math.max(1, Math.min(500, Math.round(Number(payload.copies) || 1))),
    family: payload.family === "vanity" ? "vanity" : family,
    transportUsd: Math.max(0, Number(payload.transportUsd) || 0),
    note: typeof payload.note === "string" ? payload.note : "",
    study: payload.study ?? null,
    scopes: Array.isArray(payload.scopes) ? payload.scopes : [],
    price: payload.price ?? null,
  };
}

function toEstimate(row: EstimateRow): GuidedEstimate {
  return {
    id: row.id,
    bidId: row.bid_id,
    pageId: row.page_id,
    pageLabel: row.page_label,
    name: row.name,
    status: row.status,
    activeStep: row.active_step,
    error: row.error ?? "",
    payload: readPayload(row.payload, "kitchen"),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

function estimateError(error: unknown): string {
  const raw = error instanceof Error ? error.message.replace(/sk-[A-Za-z0-9_-]+/g, "sk-…") : "The estimate failed";
  if (/timed out/i.test(raw)) return "This step took too long and was stopped. Run it again.";
  if (/did not return/i.test(raw)) return "The sheet reader did not return a result. Run this step again.";
  if (/^400\b/.test(raw)) return "The sheet reader rejected this step. Run it again.";
  return raw.slice(0, 180);
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}
