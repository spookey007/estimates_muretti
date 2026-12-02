import { query } from "@/lib/db/client";
import { completeVisionText } from "@/lib/ost/ai-jobs";
import { loadPriceBook } from "@/lib/ost/price-book-store";
import { buildEstimatePrompt, parseCabinetTakeoff, priceCabinets, type EstimatePrice, type PriceFamily, type SkippedMark } from "@/ost/price-book";

export type EstimateJob = {
  id: string;
  bidId: string;
  pageId: string;
  pageLabel: string;
  status: "running" | "ready" | "failed" | "dismissed";
  error: string;
  result: EstimateResult | null;
  createdAt: string;
};

export type EstimateResult = {
  pageLabel: string;
  name: string;
  customPrompt: string;
  skipped: SkippedMark[];
  price: EstimatePrice;
};

type JobRow = {
  id: string;
  bid_id: string;
  page_id: string;
  page_label: string;
  status: EstimateJob["status"];
  error: string;
  result: EstimateResult | null;
  created_at: Date | string;
};

const visibleToUser = `(
  user_id = $1
  OR EXISTS (
    SELECT 1
    FROM ost_documents d, jsonb_array_elements(COALESCE(d.payload->'bids', '[]'::jsonb)) AS bid
    WHERE d.user_id = $1 AND bid->>'id' = ost_estimate_jobs.bid_id
  )
)`;

const globalJobs = globalThis as { __ostEstimateJobs?: Map<string, Promise<void>> };
const jobs = globalJobs.__ostEstimateJobs ?? new Map<string, Promise<void>>();
globalJobs.__ostEstimateJobs = jobs;

export async function listEstimateJobs(userId: string, bidId?: string): Promise<EstimateJob[]> {
  await query(
    `UPDATE ost_estimate_jobs
     SET status = 'failed', error = 'This estimate stopped before a result came back. Run it again.', updated_at = NOW()
     WHERE user_id = $1 AND status = 'running' AND updated_at < NOW() - INTERVAL '8 minutes'`,
    [userId],
  );
  const found = bidId
    ? await query<JobRow>(
      `SELECT id, bid_id, page_id, page_label, status, error, result, created_at
       FROM ost_estimate_jobs
       WHERE bid_id = $2 AND status IN ('running', 'ready', 'failed') AND ${visibleToUser}
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId, bidId],
    )
    : await query<JobRow>(
      `SELECT id, bid_id, page_id, page_label, status, error, result, created_at
       FROM ost_estimate_jobs
       WHERE status IN ('running', 'ready', 'failed') AND ${visibleToUser}
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId],
    );
  return found.rows.map(toJob);
}

export async function startEstimateJob(input: {
  userId: string;
  bidId: string;
  pageId: string;
  pageLabel: string;
}): Promise<EstimateJob> {
  const inserted = await query<JobRow>(
    `INSERT INTO ost_estimate_jobs (user_id, bid_id, page_id, page_label)
     VALUES ($1, $2, $3, $4)
     RETURNING id, bid_id, page_id, page_label, status, error, result, created_at`,
    [input.userId, input.bidId, input.pageId, input.pageLabel.slice(0, 80)],
  );
  return toJob(inserted.rows[0]);
}

export function runEstimateJob(input: {
  id: string;
  userId: string;
  pageLabel: string;
  customPrompt: string;
  group: string;
  copies: number;
  family: PriceFamily;
  images: string[];
}): Promise<void> {
  const work = finishEstimateJob(input).finally(() => jobs.delete(input.id));
  jobs.set(input.id, work);
  return work;
}

async function finishEstimateJob(input: {
  id: string;
  userId: string;
  pageLabel: string;
  customPrompt: string;
  group: string;
  copies: number;
  family: PriceFamily;
  images: string[];
}): Promise<void> {
  const beat = setInterval(() => {
    void query(
      `UPDATE ost_estimate_jobs SET updated_at = NOW() WHERE id = $1 AND user_id = $2 AND status = 'running'`,
      [input.id, input.userId],
    ).catch(() => undefined);
  }, 15000);
  try {
    const catalog = await loadPriceBook();
    const prompts = buildEstimatePrompt(input.pageLabel, input.customPrompt, catalog.items, input.images.length);
    console.log(`[ost-estimate] measuring ${input.id} ${input.pageLabel} in ${input.images.length} parts`);
    const raw = await completeVisionText(prompts.system, prompts.user, input.images);
    const measured = parseCabinetTakeoff(raw);
    const price = priceCabinets(catalog.items, measured.counts, {
      group: input.group,
      copies: input.copies,
      family: input.family,
      rates: catalog.rates,
    });
    const result: EstimateResult = {
      pageLabel: input.pageLabel,
      name: measured.name,
      customPrompt: input.customPrompt,
      skipped: measured.skipped,
      price,
    };
    await query(
      `UPDATE ost_estimate_jobs SET status = 'ready', result = $3::jsonb, error = '', updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status IN ('running', 'failed')`,
      [input.id, input.userId, JSON.stringify(result)],
    );
    console.log(`[ost-estimate] ready ${input.id}`);
  } catch (error) {
    const message = estimateError(error);
    console.error(`[ost-estimate] failed ${input.id}: ${message.slice(0, 180)}`);
    await query(
      `UPDATE ost_estimate_jobs SET status = 'failed', error = $3, updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status = 'running'`,
      [input.id, input.userId, message.slice(0, 180)],
    );
  } finally {
    clearInterval(beat);
  }
}

function estimateError(error: unknown): string {
  const raw = error instanceof Error ? error.message.replace(/sk-[A-Za-z0-9_-]+/g, "sk-…") : "The estimate failed";
  if (/timed out/i.test(raw)) return "The estimate took too long and was stopped. Run it again.";
  if (/^400\b/.test(raw)) return "The estimate reader rejected the request. Run it again.";
  return raw.slice(0, 180);
}

function toJob(row: JobRow): EstimateJob {
  return {
    id: row.id,
    bidId: row.bid_id,
    pageId: row.page_id,
    pageLabel: row.page_label,
    status: row.status,
    error: row.error ?? "",
    result: row.result,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}
