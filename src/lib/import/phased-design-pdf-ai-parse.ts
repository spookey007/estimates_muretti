import { extractJsonFromModelText } from "@/lib/import/parse-design-import";
import {
  parseDrawingAnalysis,
  type DrawingAnalysis,
} from "@/lib/import/drawing-analysis";

/** Split parse helper so analyze providers do not circular-import the orchestrator. */
export function parseAnalysisFromModelText(text: string): DrawingAnalysis {
  const raw = extractJsonFromModelText(text);
  return parseDrawingAnalysis(raw);
}
