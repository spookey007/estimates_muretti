export type ImportAiProvider = "gemini" | "openai-compatible" | "anthropic";

export interface ImportAiConfig {
  apiKey: string;
  model: string;
  baseURL: string;
  provider: ImportAiProvider;
  /** Optional GPT-6 reasoning_effort override for this call. */
  reasoningEffort?: string;
}

const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-6";
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
/** Highest intelligence — complex PDF takeoff / professional work (OpenAI guide). */
const DEFAULT_OPENAI_MODEL = "gpt-6-astra";
/** Near-Astra quality at lower cost — good default for lighter imports. */
export const OPENAI_MODEL_SOL = "gpt-6.1-sol";
/** Fast / high-volume — smoke tests, short prompts. */
export const OPENAI_MODEL_LUNA = "gpt-6-luna";
const DEFAULT_AGENT_ROUTER_MODEL = "gpt-6-astra";
const DEFAULT_AGENT_ROUTER_BASE = "https://agentrouter.org/v1";
const DEFAULT_OPENAI_BASE = "https://api.openai.com/v1";

function detectProvider(
  model: string,
  apiKey: string,
  baseURL: string,
): ImportAiProvider {
  const m = model.toLowerCase();
  const url = baseURL.toLowerCase();

  if (url.includes("generativelanguage.googleapis.com") || m.startsWith("gemini")) {
    return "gemini";
  }
  if (apiKey.startsWith("AIza")) {
    return "gemini";
  }
  if (baseURL.length > 0) {
    return "openai-compatible";
  }
  if (
    m.startsWith("gpt") ||
    m.includes("astra") ||
    m.includes("luna") ||
    m.includes("sol") ||
    m.startsWith("o1") ||
    m.startsWith("o3") ||
    m.startsWith("o4")
  ) {
    return "openai-compatible";
  }
  if (m.startsWith("claude") || m.startsWith("anthropic")) {
    return "anthropic";
  }
  return "anthropic";
}

/**
 * Reads AI env vars.
 *
 * Priority:
 * 1) Native OpenAI when OPENAI_API_KEY is set (unless AGENT_ROUTER_FORCE=1)
 *    OPENAI_API_KEY=sk-proj-...
 *    OPENAI_MODEL=gpt-6-astra | gpt-6.1-sol | gpt-6-luna
 *    Docs: https://developers.openai.com/api/docs/guides/latest-model
 * 2) AgentRouter when AGENT_ROUTER_API_KEY is set (or forced)
 * 3) Anthropic / TeamoRouter
 *
 * Model pick (OpenAI GPT-6 family):
 *   gpt-6-astra  — hardest takeoff / max accuracy
 *   gpt-6.1-sol  — balanced cost vs quality
 *   gpt-6-luna   — fast / cheap / high volume
 */
export function getImportAiConfig(): ImportAiConfig {
  const agentRouterKey =
    process.env.AGENT_ROUTER_API_KEY?.trim() ||
    process.env.AGENTROUTER_API_KEY?.trim() ||
    "";
  const authToken = process.env.ANTHROPIC_AUTH_TOKEN?.trim() || "";
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim() || "";
  const openaiKey = process.env.OPENAI_API_KEY?.trim() || "";
  const forceAgentRouter =
    process.env.AGENT_ROUTER_FORCE === "1" ||
    process.env.IMPORT_AI_PROVIDER?.trim().toLowerCase() === "agentrouter";
  const forceOpenAI =
    process.env.IMPORT_AI_PROVIDER?.trim().toLowerCase() === "openai";

  // Native OpenAI preferred when key is present (unless AgentRouter is forced).
  const useNativeOpenAI =
    Boolean(openaiKey) && (forceOpenAI || !forceAgentRouter);
  if (useNativeOpenAI) {
    const model =
      process.env.OPENAI_MODEL?.trim() ||
      process.env.AGENT_ROUTER_MODEL?.trim() ||
      DEFAULT_OPENAI_MODEL;
    const baseURL =
      process.env.OPENAI_BASE_URL?.trim() || DEFAULT_OPENAI_BASE;
    return {
      apiKey: openaiKey,
      model,
      baseURL,
      provider: "openai-compatible",
    };
  }

  // AgentRouter when forced, or when no native OpenAI key
  if (agentRouterKey) {
    const protocol = (
      process.env.AGENT_ROUTER_PROTOCOL?.trim() || "openai"
    ).toLowerCase();
    const model =
      process.env.AGENT_ROUTER_MODEL?.trim() ||
      process.env.OPENAI_MODEL?.trim() ||
      DEFAULT_AGENT_ROUTER_MODEL;
    if (protocol === "anthropic") {
      const baseURL =
        process.env.AGENT_ROUTER_API_BASE?.trim() ||
        process.env.AGENTROUTER_API_BASE?.trim() ||
        "https://agentrouter.org";
      return {
        apiKey: agentRouterKey,
        model,
        baseURL: baseURL.replace(/\/v1\/?$/, ""),
        provider: "anthropic",
      };
    }
    const baseURL =
      process.env.AGENT_ROUTER_API_BASE?.trim() ||
      process.env.AGENTROUTER_API_BASE?.trim() ||
      DEFAULT_AGENT_ROUTER_BASE;
    return {
      apiKey: agentRouterKey,
      model,
      baseURL,
      provider: "openai-compatible",
    };
  }

  const baseURL =
    process.env.ANTHROPIC_BASE_URL?.trim() ||
    process.env.OPENAI_BASE_URL?.trim() ||
    "";

  const apiKey =
    (baseURL
      ? authToken || anthropicKey || openaiKey
      : anthropicKey || authToken || openaiKey) || "";

  let model =
    process.env.ANTHROPIC_MODEL?.trim() ||
    process.env.OPENAI_MODEL?.trim() ||
    "";
  if (!model) {
    if (baseURL.includes("googleapis.com")) model = DEFAULT_GEMINI_MODEL;
    else if (
      baseURL.includes("teamorouter.com") ||
      baseURL.includes("openai.com") ||
      baseURL.includes("agentrouter.org") ||
      (!anthropicKey && !authToken && Boolean(openaiKey))
    ) {
      model = DEFAULT_OPENAI_MODEL;
    } else model = DEFAULT_ANTHROPIC_MODEL;
  }

  const resolvedBase =
    baseURL ||
    (!anthropicKey && !authToken && openaiKey ? DEFAULT_OPENAI_BASE : "");

  return {
    apiKey,
    model,
    baseURL: resolvedBase,
    provider: detectProvider(model, apiKey, resolvedBase),
  };
}

export function getImportAiConfigLabel(config: ImportAiConfig): string {
  const via =
    config.provider === "gemini"
      ? "Google Gemini"
      : /agentrouter\.org/i.test(config.baseURL)
        ? config.provider === "anthropic"
          ? "AgentRouter Anthropic"
          : "AgentRouter"
        : /api\.openai\.com/i.test(config.baseURL)
          ? "OpenAI"
          : config.provider === "openai-compatible"
            ? "OpenAI-compatible API"
            : "Anthropic";
  return `${config.model} (${via})`;
}

export type ImportAiPhase = "analyze" | "takeoff";

/**
 * Phase-aware model pick:
 * - analyze: fast scout (OPENAI_MODEL_ANALYZE or luna/sol)
 * - takeoff: accuracy (OPENAI_MODEL_TAKEOFF or OPENAI_MODEL / astra)
 */
export function getImportAiConfigForPhase(
  phase: ImportAiPhase,
): ImportAiConfig {
  const base = getImportAiConfig();
  if (base.provider !== "openai-compatible") {
    return base;
  }

  const analyzeModel =
    process.env.OPENAI_MODEL_ANALYZE?.trim() ||
    process.env.AGENT_ROUTER_MODEL_ANALYZE?.trim() ||
    OPENAI_MODEL_LUNA;
  const takeoffModel =
    process.env.OPENAI_MODEL_TAKEOFF?.trim() ||
    process.env.OPENAI_MODEL?.trim() ||
    process.env.AGENT_ROUTER_MODEL?.trim() ||
    DEFAULT_OPENAI_MODEL;

  if (phase === "analyze") {
    return {
      ...base,
      model: analyzeModel,
      reasoningEffort: reasoningEffortForPhase("analyze"),
    };
  }
  return {
    ...base,
    model: takeoffModel,
    reasoningEffort: reasoningEffortForPhase("takeoff"),
  };
}

export type SheetAiProvider = "openai" | "claude" | "gemini";

export type SheetReaderConfig = {
  provider: SheetAiProvider;
  model: string;
  effort: string;
  apiKey: string;
  baseURL: string;
};

/**
 * On-screen takeoff sheet reader.
 * SHEET_AI_PROVIDER chooses openai, claude, or gemini.
 * OPENAI_MODEL_SHEET overrides the model when it matches that provider.
 * OPENAI_REASONING_EFFORT_SHEET applies to OpenAI only.
 */
export function sheetReaderModel(): SheetReaderConfig {
  const provider = sheetProvider(process.env.SHEET_AI_PROVIDER);
  const requested = process.env.OPENAI_MODEL_SHEET?.trim() || "";
  if (provider === "claude") {
    const named = requested.toLowerCase().includes("claude") ? requested : "";
    return {
      provider,
      model: named || process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL,
      effort: "none",
      apiKey: process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim() || "",
      baseURL: process.env.ANTHROPIC_BASE_URL?.trim() || "",
    };
  }
  if (provider === "gemini") {
    const named = requested.toLowerCase().includes("gemini") ? requested : "";
    const googleKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || "";
    const routed = process.env.ANTHROPIC_API_KEY?.trim() || "";
    return {
      provider,
      model: named || process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
      effort: "none",
      apiKey: googleKey || (routed.startsWith("AIza") ? routed : ""),
      baseURL: "",
    };
  }
  const model = requested || OPENAI_MODEL_LUNA;
  const base = getImportAiConfig();
  return {
    provider: "openai",
    model,
    effort: process.env.OPENAI_REASONING_EFFORT_SHEET?.trim()
      || (model.toLowerCase().includes("luna") ? "none" : "low"),
    apiKey: base.apiKey,
    baseURL: base.baseURL,
  };
}

function sheetProvider(value: string | undefined): SheetAiProvider {
  const name = value?.trim().toLowerCase() || "openai";
  if (name === "claude" || name === "anthropic") return "claude";
  if (name === "gemini" || name === "google") return "gemini";
  return "openai";
}

/** Reasoning effort override per phase for GPT-6. */
export function reasoningEffortForPhase(
  phase: ImportAiPhase,
): string | undefined {
  if (phase === "analyze") {
    return (
      process.env.OPENAI_REASONING_EFFORT_ANALYZE?.trim() ||
      process.env.OPENAI_REASONING_EFFORT?.trim() ||
      "low"
    );
  }
  return (
    process.env.OPENAI_REASONING_EFFORT_TAKEOFF?.trim() ||
    process.env.OPENAI_REASONING_EFFORT?.trim() ||
    "high"
  );
}
