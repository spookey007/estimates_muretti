/**
 * Loads the hybrid CV + LLM + deterministic pricing pipeline config.
 * ONNX segmentation is staged; text/vision/guards/pricing modules are active.
 */

import pipelineJson from "@/lib/import/pipeline-cv-config.json";

export type PipelineCvConfig = typeof pipelineJson;

export function getPipelineCvConfig(): PipelineCvConfig {
  return pipelineJson;
}

export function getGuardrailRules() {
  return getPipelineCvConfig().post_processing_sanity_guardrails.rules;
}

export function getPipelineId(): string {
  return getPipelineCvConfig().pipeline_id;
}

export function getAccuracyCeilingPct(): number {
  return (
    getPipelineCvConfig().accuracy_reporting.never_claim_above_pct_without_cv_model ??
    92
  );
}
