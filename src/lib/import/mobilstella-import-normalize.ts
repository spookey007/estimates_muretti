import { lookupMobilstellaCode } from "@/data/mobilstella-kreo-2026";
import type { EstimateLineInput, LineRole } from "@/lib/types";

/** Map semantic takeoff roles ? default Mobilstella KREO SKUs when AI omitted product_code. */
function codeForRole(line: EstimateLineInput): string | undefined {
  const l = line.l ?? 0;
  switch (line.role) {
    case "back_panel":
      return l >= 550 ? "JS11I6X0" : "JS11I4X0";
    case "upright":
    case "corner_upright":
      return "JSP13AX0";
    case "shelf":
    case "shoe_rack":
      return l >= 550 ? "JS91MC60" : "JS91MC40";
    case "clothes_tube":
      return l >= 500 ? "YP3QB160" : "YP3QB140";
    case "footboard":
      return "CI1VMCZ0";
    case "flexy_led_shelf":
    case "flexy_led_drawer":
    case "flexy_led_side":
      return "YX37F3C0";
    case "flexy_power":
      return "YXD171C0";
    case "custom_panel_sqm":
    case "linear_filler":
      return "CAZZMZZ0";
    case "product_code":
      return line.product_code?.trim().toUpperCase();
    default:
      return undefined;
  }
}

function dimNote(line: EstimateLineInput): string {
  const parts: string[] = [];
  if (line.h != null) parts.push(`H${Math.round(line.h)}`);
  if (line.l != null) parts.push(`L${Math.round(line.l)}`);
  if (line.d != null) parts.push(`D${Math.round(line.d)}`);
  return parts.join(" ");
}

/**
 * Force Mobilstella import lines onto role=product_code with a catalog SKU.
 * Adds bracket companion lines for shelves when AI forgot them.
 */
export function normalizeMobilstellaImportLines(
  lines: EstimateLineInput[],
): { lines: EstimateLineInput[]; warnings: string[] } {
  const warnings: string[] = [];
  const out: EstimateLineInput[] = [];

  for (const raw of lines) {
    let code = raw.product_code?.trim().toUpperCase();
    if (!code) code = codeForRole(raw);

    if (!code || !lookupMobilstellaCode(code)) {
      warnings.push(
        `${raw.line_id || "line"} (${raw.room ?? "?"}): no Mobilstella SKU for role ${raw.role}` +
          (raw.product_code ? ` / code ${raw.product_code}` : ""),
      );
      out.push({
        ...raw,
        role: "product_code",
        product_code: code || raw.product_code,
        notes: [
          raw.notes,
          `AI role=${raw.role}`,
          dimNote(raw),
          "manual review - unknown SKU",
        ]
          .filter(Boolean)
          .join(" | "),
      });
      continue;
    }

    const notes = [
      raw.notes,
      raw.role !== "product_code" ? `from ${raw.role}` : undefined,
      dimNote(raw) || undefined,
    ]
      .filter(Boolean)
      .join(" | ");

    out.push({
      ...raw,
      role: "product_code" as LineRole,
      product_code: code,
      notes: notes || raw.notes,
    });

    // If AI used semantic "shelf" (not already product_code), add KREO brackets.
    if (raw.role === "shelf" || raw.role === "shoe_rack") {
      const qty = raw.quantity || 1;
      out.push({
        line_id: `${raw.line_id}-BL`,
        room: raw.room,
        role: "product_code",
        product_code: "JSP511C3",
        quantity: qty,
        finish: raw.finish,
        notes: `Auto brackets LH for shelf ${raw.line_id}`,
      });
      out.push({
        line_id: `${raw.line_id}-BR`,
        room: raw.room,
        role: "product_code",
        product_code: "JSP511C1",
        quantity: qty,
        finish: raw.finish,
        notes: `Auto brackets RH for shelf ${raw.line_id}`,
      });
    }
  }

  // Re-number line ids sequentially for the app.
  return {
    lines: out.map((line, i) => ({
      ...line,
      line_id: `L${String(i + 1).padStart(2, "0")}`,
    })),
    warnings,
  };
}
