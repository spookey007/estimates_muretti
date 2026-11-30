/**
 * Validate drawing-import commercial reconcile (AI rooms -> Anne sold $).
 * No live AI call — simulates AI room detection + draft SKUs.
 * Run: npm run test:design-reconcile
 */
import {
  ANNE_INSTALL_USD,
  ANNE_INTERNAL_LIST_EUR,
  anneMobilstellaLaundryTotalUsd,
} from "../src/data/commercial-rules";
import { buildEstimate } from "../src/lib/engine/price";
import { runDesignTakeoffGuards } from "../src/lib/import/design-takeoff-guards";
import { matchItalyQuoteForRoom } from "../src/lib/import/match-room-to-quote";
import { reconcileDesignToBilling } from "../src/lib/import/reconcile-design-to-billing";
import type { ItalyQuoteParsed } from "../src/lib/import/parse-italy-mobilstella";
import type { EstimateRequest } from "../src/lib/types";

let failed = 0;
function check(label: string, ok: boolean, detail?: string) {
  if (ok) console.log(`PASS  ${label}`);
  else {
    failed++;
    console.log(`FAIL  ${label}${detail ? `: ${detail}` : ""}`);
  }
}

function baseRequest(
  rooms: { room: string; skuLines?: number }[],
): EstimateRequest {
  const lines = [];
  let n = 1;
  for (const r of rooms) {
    const count = r.skuLines ?? 3;
    for (let i = 0; i < count; i++) {
      lines.push({
        line_id: `A${String(n).padStart(2, "0")}`,
        room: r.room,
        role: "product_code" as const,
        quantity: 1,
        product_code: i % 2 === 0 ? "JS91MC40" : "JSP511C3",
        finish: "melamine" as const,
      });
      n += 1;
    }
  }
  return {
    schema_version: "1",
    project_name: "Anne reconcile sim",
    price_list_id: "mobilstella-kreo-2026",
    measurement_unit: "mm",
    measurement_basis: "panel",
    system: "with_panels",
    finish: "melamine",
    currency_display: "USD",
    lines,
  };
}

console.log("=== 1) AI room names -> Anne Internal commercial (millwork) ===\n");

const aiRooms = baseRequest([
  { room: "Foyer Closet", skuLines: 8 },
  { room: "Linen Closet", skuLines: 6 },
  { room: "Closet Bedroom 2", skuLines: 5 },
  { room: "Closet Bedroom 3", skuLines: 12 },
  { room: "Closet Bedroom 4", skuLines: 9 },
  { room: "Laundry Room", skuLines: 4 },
]);

const guards = runDesignTakeoffGuards(aiRooms);
console.log("Guards:", guards.length ? guards.join(" | ") : "(none)");

const reconciled = reconcileDesignToBilling(aiRooms, {
  mode: "commercial_rooms",
  use_anne_internal_list: true,
  include_install: false,
  include_dallagnese: false,
});
const est = buildEstimate(reconciled.request);
const target = anneMobilstellaLaundryTotalUsd();

console.log(
  "Billing lines:",
  reconciled.request.lines
    .map((l) => `${l.product_code}=EUR${l.list_price_eur}`)
    .join(" | "),
);
console.log(`Total USD ${est.total_net} vs Anne ${target}`);
check("reconcile rooms count == 6", reconciled.request.lines.length === 6);
check(
  "drawing path total == Anne Mobilstella+Laundry $34,728",
  est.total_net === target,
  String(est.total_net),
);

const byCode: Record<string, number> = {
  "ANNE-FOYER-MEL": ANNE_INTERNAL_LIST_EUR.foyer.client_usd,
  "ANNE-LINEN-MEL": ANNE_INTERNAL_LIST_EUR.linen.client_usd,
  "ANNE-BED2-MEL": ANNE_INTERNAL_LIST_EUR.bed2.client_usd,
  "ANNE-BED3-MEL": ANNE_INTERNAL_LIST_EUR.bed3.client_usd,
  "ANNE-BED4-MEL": ANNE_INTERNAL_LIST_EUR.bed4.client_usd,
  "ANNE-LAUNDRY-MITTEL": ANNE_INTERNAL_LIST_EUR.laundry.client_usd,
};
for (const line of est.lines) {
  const want = byCode[line.code];
  if (want != null) {
    check(`${line.code} == $${want}`, line.line_total === want, String(line.line_total));
  }
}

console.log("\n=== 2) Noisy AI SKU counts still lock when rooms match ===\n");
const noisy = baseRequest([
  { room: "FOYER CLOSET - elevation A", skuLines: 1 },
  { room: "linen", skuLines: 40 },
  { room: "Bedroom #2 W.I.C.", skuLines: 2 },
  { room: "WARDROBE BEDROOM 3", skuLines: 25 },
  { room: "bed 4 closet", skuLines: 3 },
  { room: "Laundry panels Mittel", skuLines: 7 },
]);
const noisyRec = reconcileDesignToBilling(noisy, {
  mode: "commercial_rooms",
  use_anne_internal_list: true,
});
const noisyEst = buildEstimate(noisyRec.request);
check(
  "noisy SKU qty still hits Anne $34,728",
  noisyEst.total_net === target,
  String(noisyEst.total_net),
);

console.log("\n=== 3) Install + Dallagnese flags ===\n");
const withExtras = reconcileDesignToBilling(
  baseRequest([
    { room: "Foyer Closet" },
    { room: "Linen Closet" },
    { room: "Closet Bedroom 2" },
    { room: "Closet Bedroom 3" },
    { room: "Closet Bedroom 4" },
    { room: "Laundry Room" },
    { room: "Her Closet" },
    { room: "His Closet" },
  ]),
  {
    mode: "commercial_rooms",
    use_anne_internal_list: true,
    include_install: true,
    include_dallagnese: true,
  },
);
const extrasEst = buildEstimate(withExtras.request);
const grand =
  target +
  ANNE_INTERNAL_LIST_EUR.her.client_usd +
  ANNE_INTERNAL_LIST_EUR.his.client_usd +
  ANNE_INSTALL_USD;
check(
  "full Anne path == $97,849",
  extrasEst.total_net === grand,
  `${extrasEst.total_net} vs ${grand}`,
);

console.log("\n=== 4) ai_bom mode keeps draft SKUs (not locked) ===\n");
const bomMode = reconcileDesignToBilling(aiRooms, {
  mode: "ai_bom",
  use_anne_internal_list: true,
});
check(
  "ai_bom keeps original line count",
  bomMode.request.lines.length === aiRooms.lines.length,
);
const bomEst = buildEstimate(bomMode.request);
check(
  "ai_bom total differs from Anne lock (expected)",
  bomEst.total_net !== target,
  String(bomEst.total_net),
);

console.log("\n=== 5) Takeoff guards catch bad structure ===\n");
const bad = baseRequest([{ room: "Mystery Closet", skuLines: 2 }]);
const mysteryGuards = runDesignTakeoffGuards(bad);
check(
  "unknown room warns",
  mysteryGuards.some((w) => w.includes("custom label")),
);

const shelfOnly: EstimateRequest = {
  ...baseRequest([{ room: "Foyer Closet", skuLines: 1 }]),
  lines: [
    {
      line_id: "L01",
      room: "Foyer Closet",
      role: "product_code",
      quantity: 5,
      product_code: "JS91MC40",
      finish: "melamine",
    },
  ],
};
const shelfGuards = runDesignTakeoffGuards(shelfOnly);
check(
  "shelves without brackets warn",
  shelfGuards.some((w) => w.includes("no brackets")),
);

const denseBed3: EstimateRequest = {
  ...baseRequest([{ room: "Bedroom #3 Closet", skuLines: 1 }]),
  lines: [
    {
      line_id: "L01",
      room: "Bedroom #3 Elevation A",
      role: "product_code",
      quantity: 8,
      product_code: "JSP13140",
      l: 2000,
      finish: "melamine",
    },
    {
      line_id: "L02",
      room: "Bedroom #3 Elevation B",
      role: "product_code",
      quantity: 8,
      product_code: "JSP13140",
      l: 2000,
      finish: "melamine",
    },
    {
      line_id: "L03",
      room: "Bedroom #3 Elevation A",
      role: "product_code",
      quantity: 2,
      product_code: "JS91MC40",
      finish: "melamine",
    },
    {
      line_id: "L04",
      room: "Bedroom #3 Elevation B",
      role: "product_code",
      quantity: 2,
      product_code: "JS91MC40",
      finish: "melamine",
    },
  ],
};
const denseGuards = runDesignTakeoffGuards(denseBed3);
check(
  "Bed3 elevation split warned",
  denseGuards.some((w) => /elevations|double-count|density/i.test(w)),
);

console.log("\n=== 6) require_commercial_lock skips unlocked rooms ===\n");
const mixed = baseRequest([
  { room: "Foyer Closet", skuLines: 2 },
  { room: "Guest Pantry", skuLines: 4 },
]);
const lockedOnly = reconcileDesignToBilling(mixed, {
  mode: "commercial_rooms",
  use_anne_internal_list: true,
  require_commercial_lock: true,
});
check("only Foyer locked", lockedOnly.locked_rooms.length === 1);
check("Guest Pantry skipped", lockedOnly.draft_rooms.includes("Guest Pantry"));
check(
  "partial total == Foyer only $4423",
  buildEstimate(lockedOnly.request).total_net ===
    ANNE_INTERNAL_LIST_EUR.foyer.client_usd,
);

console.log("\n=== 7) Italy fuzzy match for new-client rooms ===\n");
const quotes: ItalyQuoteParsed[] = [
  {
    reference: "SMITH RES master suite closet",
    public_price_eur: 2500,
    net_price_eur: 1300,
    discount_note: null,
    lines: [],
    warnings: [],
  },
  {
    reference: "SMITH RES bedroom #3 closet",
    public_price_eur: 1800,
    net_price_eur: 900,
    discount_note: null,
    lines: [],
    warnings: [],
  },
];
const used = new Set<string>();
const m1 = matchItalyQuoteForRoom("Closet Bedroom 3", quotes, used);
check("fuzzy bed3 match", m1?.public_price_eur === 1800);
if (m1) used.add(m1.quote.reference);
const m2 = matchItalyQuoteForRoom("Master Suite Closet", quotes, used);
check("fuzzy master match", m2?.public_price_eur === 2500);

const italyJob = reconcileDesignToBilling(
  baseRequest([
    { room: "Closet Bedroom 3" },
    { room: "Master Suite Closet" },
  ]),
  {
    mode: "commercial_rooms",
    use_anne_internal_list: false,
    italyQuotes: quotes,
    require_commercial_lock: true,
  },
);
const italyEst = buildEstimate(italyJob.request);
const italyTarget =
  Math.round(1800 * 2.35) + Math.round(2500 * 2.35);
check(
  "Italy PUBLIC x 2.35 for two rooms",
  italyEst.total_net === italyTarget,
  `${italyEst.total_net} vs ${italyTarget}`,
);
check("italy job fully locked", italyJob.billing_locked === true);

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log(
  "\nDesign reconcile validation OK - drawing rooms + commercial lock match Anne sold $",
);
