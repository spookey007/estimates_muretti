import {
  ANNE_ROOM_PACKAGES,
  lookupMobilstellaCode,
  PRICE_LIST_ID,
  PRICE_LIST_LABEL,
  type MobilstellaFinish,
} from "@/data/mobilstella-kreo-2026";
import {
  DEFAULT_COMMERCIAL_PROFILE,
  multiplierForVendor,
  toCustomerUsd,
  type VendorKind,
} from "@/data/commercial-rules";
import type {
  EstimateLineInput,
  EstimateRequest,
  EstimateResponse,
  PricedLine,
} from "@/lib/types";

function sumMoney(values: number[]): number {
  const cents = values.reduce((acc, v) => acc + Math.round(v * 100), 0);
  return cents / 100;
}

function vendorForLine(line: EstimateLineInput, code: string): VendorKind {
  if (line.vendor) return line.vendor;
  if (
    code === "ANNE-LAUNDRY-MITTEL" ||
    code.includes("MITTEL") ||
    code.includes("LAUNDRY")
  ) {
    return "mittel";
  }
  if (
    code.includes("DALLAGNESE") ||
    code === "ANNE-HER-DALL" ||
    code === "ANNE-HIS-DALL" ||
    code.startsWith("ANNE-HER") ||
    code.startsWith("ANNE-HIS")
  ) {
    return "dallagnese";
  }
  return "mobilstella";
}

function priceMobilstellaLine(
  req: EstimateRequest,
  line: EstimateLineInput,
  asUsd: boolean,
): PricedLine {
  const warnings: string[] = [];
  const finish: MobilstellaFinish = line.finish ?? req.finish;
  const qty = line.quantity || 1;
  const inputMm = {
    h: line.h,
    l: line.l,
    d: line.d,
  };
  const profile = DEFAULT_COMMERCIAL_PROFILE;

  if (line.role !== "product_code") {
    return {
      line_id: line.line_id,
      room: line.room,
      role: line.role,
      quantity: qty,
      input_mm: inputMm,
      resolved_mm: {},
      code: "-",
      description: `Mobilstella: use role product_code (got ${line.role})`,
      unit_price: 0,
      line_total: 0,
      accuracy: "manual_review",
      warnings: [
        ...warnings,
        "Mobilstella prices product_code lines (SKU, packages, or vendor list EUR).",
      ],
      notes: line.notes,
      line_kind: "product",
      finish_applied: finish,
    };
  }

  const raw = line.product_code?.trim().toUpperCase() || "VENDOR-LIST";
  const entry = lookupMobilstellaCode(raw);
  const vendor = vendorForLine(line, raw);
  const mult = multiplierForVendor(vendor, profile);

  // Billing path: explicit list EUR from Italy / Internal / ECAD wins.
  let listEur: number | undefined =
    typeof line.list_price_eur === "number" && line.list_price_eur > 0
      ? line.list_price_eur
      : undefined;

  if (listEur === undefined) {
    if (!entry) {
      return {
        line_id: line.line_id,
        room: line.room,
        role: line.role,
        quantity: qty,
        input_mm: inputMm,
        resolved_mm: {},
        code: raw,
        description: `Unknown Mobilstella code ${raw}`,
        unit_price: 0,
        line_total: 0,
        accuracy: "manual_review",
        warnings: [`Unknown product code: ${raw} (no list_price_eur)`],
        notes: line.notes,
        line_kind: "product",
        finish_applied: finish,
      };
    }
    listEur = finish === "lacquered" ? entry.lacquered : entry.melamine;
  }

  const unitPrice = asUsd
    ? toCustomerUsd(listEur, vendor, profile)
    : Math.round(listEur * 100) / 100;
  const pkg = ANNE_ROOM_PACKAGES[raw];
  const description =
    entry?.description ||
    line.notes ||
    `Vendor list EUR ${listEur} x ${mult} (${vendor})`;

  return {
    line_id: line.line_id,
    room: line.room ?? pkg?.room,
    role: line.role,
    quantity: qty,
    input_mm: inputMm,
    resolved_mm: {},
    code: entry?.code ?? raw,
    description,
    unit_price: unitPrice,
    line_total: Math.round(unitPrice * qty * 100) / 100,
    accuracy: "exact",
    warnings,
    notes: [
      line.notes,
      `list EUR ${listEur}`,
      asUsd ? `x ${mult} -> USD` : "EUR list",
    ]
      .filter(Boolean)
      .join(" | "),
    line_kind: "product",
    finish_applied: finish,
  };
}

export function buildMobilstellaEstimate(request: EstimateRequest): EstimateResponse {
  if (request.price_list_id !== PRICE_LIST_ID) {
    throw new Error(`Unsupported price_list_id: ${request.price_list_id}`);
  }

  const currency = (request.currency_display || "USD").toUpperCase();
  const asUsd = currency === "USD" || currency === "US$";
  const profile = DEFAULT_COMMERCIAL_PROFILE;

  const allLines: PricedLine[] = request.lines.map((input) =>
    priceMobilstellaLine(request, input, asUsd),
  );

  if (request.include_install && (request.install_usd ?? 0) > 0) {
    const install = request.install_usd!;
    allLines.push({
      line_id: "INSTALL",
      room: "Installation",
      role: "product_code",
      quantity: 1,
      input_mm: {},
      resolved_mm: {},
      code: "INSTALL",
      description: "Closets & laundry installation (Muretti commercial)",
      unit_price: install,
      line_total: install,
      accuracy: "exact",
      warnings: [],
      notes: "Commercial install lump",
      line_kind: "product",
    });
  }

  if (request.margin_percent && request.margin_percent !== 0) {
    const factor = 1 + request.margin_percent / 100;
    for (let i = 0; i < allLines.length; i++) {
      const l = allLines[i];
      if (l.code === "INSTALL") continue;
      allLines[i] = {
        ...l,
        unit_price: Math.round(l.unit_price * factor * 100) / 100,
        line_total: Math.round(l.line_total * factor * 100) / 100,
      };
    }
  }

  const productTotals = allLines
    .filter((l) => l.accuracy !== "manual_review")
    .map((l) => l.line_total);
  const unresolved = allLines
    .filter((l) => l.accuracy === "manual_review")
    .map((l) => l.line_total);

  const structural = sumMoney(productTotals);
  const unresolvedSum = sumMoney(unresolved);
  const total_net = sumMoney([structural, unresolvedSum]);

  const hasManual = allLines.some((l) => l.accuracy === "manual_review");

  return {
    estimate_id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    price_list_id: PRICE_LIST_ID,
    price_list_label: `${PRICE_LIST_LABEL} / ${profile.label}`,
    currency: asUsd ? "USD" : "EUR",
    vat_included: false,
    project_name: request.project_name,
    measurement_basis_applied: request.measurement_basis,
    system: request.system,
    finish: request.finish,
    lines: allLines,
    subtotals: {
      structural,
      equipment: 0,
      customization: 0,
      led: 0,
      delivery: 0,
      unresolved: unresolvedSum,
    },
    total_net,
    overall_confidence: hasManual ? "low" : "high",
    warnings: allLines.flatMap((l) => l.warnings.map((w) => `${l.line_id}: ${w}`)),
    disclaimer:
      `Muretti commercial billing: list EUR x vendor multiplier ` +
      `(Mobilstella ${profile.mobilstella_eur_to_usd}, Mittel ${profile.mittel_eur_to_usd}) -> USD. ` +
      `Use Internal list EUR or Italy PUBLIC with optional Anne billing overlay. Excl. tax/VAT.`,
  };
}
