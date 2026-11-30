/**
 * Phase-1 drawing analysis result + user Q&A shapes.
 */

export type DrawingQuestionType = "single" | "multi" | "text" | "boolean";

export type DrawingQuestion = {
  id: string;
  prompt: string;
  type: DrawingQuestionType;
  options?: string[];
  required?: boolean;
  help?: string;
};

export type DrawingRoomHint = {
  room: string;
  page_hint?: string;
  notes?: string;
};

export type DrawingAnalysis = {
  project_summary: string;
  drawing_type:
    | "closet_elevations"
    | "floor_plan"
    | "mixed"
    | "unknown"
    | string;
  rooms_found: DrawingRoomHint[];
  units_detected: "mm" | "cm" | "in" | "mixed" | "unknown" | string;
  scale_notes?: string;
  finish_hints?: string[];
  questions: DrawingQuestion[];
  warnings: string[];
  confidence: "high" | "medium" | "low";
  /** Free-form notes the takeoff pass should respect. */
  analysis_notes?: string;
};

export type UserAnswers = Record<string, string | string[] | boolean>;

export function parseDrawingAnalysis(raw: unknown): DrawingAnalysis {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;

  const roomsRaw = Array.isArray(o.rooms_found) ? o.rooms_found : [];
  const rooms: DrawingRoomHint[] = [];
  for (const r of roomsRaw) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    const room = typeof row.room === "string" ? row.room.trim() : "";
    if (!room) continue;
    rooms.push({
      room,
      page_hint:
        typeof row.page_hint === "string" ? row.page_hint.trim() : undefined,
      notes: typeof row.notes === "string" ? row.notes.trim() : undefined,
    });
  }

  const questionsRaw = Array.isArray(o.questions) ? o.questions : [];
  const questions: DrawingQuestion[] = [];
  for (const q of questionsRaw) {
    if (!q || typeof q !== "object") continue;
    const row = q as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const prompt = typeof row.prompt === "string" ? row.prompt.trim() : "";
    if (!id || !prompt) continue;
    const typeRaw = String(row.type || "text");
    const type: DrawingQuestionType =
      typeRaw === "single" ||
      typeRaw === "multi" ||
      typeRaw === "boolean" ||
      typeRaw === "text"
        ? typeRaw
        : "text";
    questions.push({
      id,
      prompt,
      type,
      options: Array.isArray(row.options)
        ? row.options.filter((x): x is string => typeof x === "string")
        : undefined,
      required: row.required !== false,
      help: typeof row.help === "string" ? row.help : undefined,
    });
  }

  // Always ensure a few core questions if the model omitted them
  const ids = new Set(questions.map((q) => q.id));
  if (!ids.has("rooms_to_price") && rooms.length > 0) {
    questions.unshift({
      id: "rooms_to_price",
      prompt: "Which closets / rooms should we price?",
      type: "multi",
      options: rooms.map((r) => r.room),
      required: true,
      help: "Uncheck rooms you want to skip.",
    });
  }
  if (!ids.has("include_specialty")) {
    questions.push({
      id: "include_specialty",
      prompt: "Include specialty / other-vendor closets if drawn (e.g. lacquer His/Her)?",
      type: "boolean",
      required: false,
    });
  }
  if (!ids.has("extra_notes")) {
    questions.push({
      id: "extra_notes",
      prompt: "Anything else we should know? (finish, skip doors, only certain sheets...)",
      type: "text",
      required: false,
    });
  }

  const conf = String(o.confidence || "medium");
  const confidence: DrawingAnalysis["confidence"] =
    conf === "high" || conf === "low" ? conf : "medium";

  return {
    project_summary:
      typeof o.project_summary === "string" && o.project_summary.trim()
        ? o.project_summary.trim()
        : "Drawing analyzed. Review rooms and answer the questions below.",
    drawing_type:
      typeof o.drawing_type === "string" ? o.drawing_type : "unknown",
    rooms_found: rooms,
    units_detected:
      typeof o.units_detected === "string" ? o.units_detected : "unknown",
    scale_notes:
      typeof o.scale_notes === "string" ? o.scale_notes : undefined,
    finish_hints: Array.isArray(o.finish_hints)
      ? o.finish_hints.filter((x): x is string => typeof x === "string")
      : undefined,
    questions,
    warnings: Array.isArray(o.warnings)
      ? o.warnings.filter((x): x is string => typeof x === "string")
      : [],
    confidence,
    analysis_notes:
      typeof o.analysis_notes === "string" ? o.analysis_notes : undefined,
  };
}

export function formatUserAnswersForPrompt(answers: UserAnswers): string {
  const lines: string[] = ["## Estimator decisions (must follow)"];
  for (const [id, value] of Object.entries(answers)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      lines.push(`- ${id}: ${value.join(", ") || "(none)"}`);
    } else if (typeof value === "boolean") {
      lines.push(`- ${id}: ${value ? "yes" : "no"}`);
    } else {
      lines.push(`- ${id}: ${value}`);
    }
  }
  return lines.join("\n");
}
