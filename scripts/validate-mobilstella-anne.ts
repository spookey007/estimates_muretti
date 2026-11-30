/**
 * Compare Mobilstella engine output to Anne Benissan sold prices.
 * Run: npm run test:mobilstella
 */
import { readFileSync } from "fs";
import { join } from "path";
import {
  ANNE_CLIENT_TARGETS,
  ANNE_ROOM_PACKAGES,
  EUR_TO_USD,
  toCustomerUsd,
} from "../src/data/mobilstella-kreo-2026";
import { buildEstimate } from "../src/lib/engine/price";
import { parseCsvRequest } from "../src/lib/parsers/parse-request";

function money(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

function pct(delta: number, target: number): string {
  if (!target) return "n/a";
  return `${((delta / target) * 100).toFixed(1)}%`;
}

let failed = 0;
function check(label: string, ok: boolean, detail?: string) {
  if (ok) console.log(`PASS  ${label}`);
  else {
    failed++;
    console.log(`FAIL  ${label}${detail ? `: ${detail}` : ""}`);
  }
}

console.log("=== Anne commercial rule (Internal proposal) ===\n");
for (const pkg of Object.values(ANNE_ROOM_PACKAGES)) {
  const mult = pkg.code === "ANNE-LAUNDRY-MITTEL" ? 1.2 : EUR_TO_USD;
  const computed = Math.round(pkg.melamine * mult);
  const delta = computed - pkg.client_usd;
  check(
    `${pkg.room}: list EUR${pkg.melamine} x ${mult} ? ${money(computed)} (Anne ${money(pkg.client_usd)})`,
    delta === 0,
    `delta ${delta}`,
  );
}

console.log("\n=== Software CSV: room packages vs Anne client proposal ===\n");
const csvPath = join(
  process.cwd(),
  "public",
  "templates",
  "mobilstella",
  "anne-benissan-closets-laundry.csv",
);
const request = parseCsvRequest(readFileSync(csvPath, "utf-8"), {});
check("price_list_id", request.price_list_id === "mobilstella-kreo-2026", request.price_list_id);
check("currency USD", (request.currency_display || "").toUpperCase() === "USD");

const result = buildEstimate(request);
check("engine price list", result.price_list_id === "mobilstella-kreo-2026");
check("engine currency USD", result.currency === "USD");

const expectedByCode: Record<string, number> = {
  "ANNE-FOYER-MEL": ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.foyer,
  "ANNE-LINEN-MEL": ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.linen,
  "ANNE-BED2-MEL": ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.bedroom2,
  "ANNE-BED3-MEL": ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.bedroom3,
  "ANNE-BED4-MEL": ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.bedroom4,
  "ANNE-LAUNDRY-MITTEL": ANNE_CLIENT_TARGETS.laundry_usd,
};

console.log("\nRoom                  Software     Anne target   Delta");
console.log("-------------------- ------------ ------------ --------");
let softwareMillwork = 0;
for (const line of result.lines) {
  const target = expectedByCode[line.code] ?? 0;
  const delta = Math.round(line.line_total) - target;
  softwareMillwork += line.line_total;
  const ok = delta === 0 && line.accuracy === "exact";
  console.log(
    `${(line.room || line.code).padEnd(20)} ${money(line.line_total).padStart(12)} ${money(target).padStart(12)} ${String(delta).padStart(8)}  ${ok ? "OK" : "MISS"}`,
  );
  check(`${line.code} matches Anne`, ok, `got ${line.line_total} want ${target}`);
}

const millworkTarget =
  ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.foyer +
  ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.linen +
  ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.bedroom2 +
  ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.bedroom3 +
  ANNE_CLIENT_TARGETS.mobilstella_rooms_usd.bedroom4 +
  ANNE_CLIENT_TARGETS.laundry_usd;

// Note: full client millwork $76,027 also includes Dallagnese His/Her.
const dallagnese =
  ANNE_CLIENT_TARGETS.dallagnese_usd.her + ANNE_CLIENT_TARGETS.dallagnese_usd.his;
const anneMobilstellaPlusLaundry = ANNE_CLIENT_TARGETS.millwork_total_usd - dallagnese;

console.log("\n=== Totals ===\n");
console.log(`Software Mobilstella+Laundry: ${money(softwareMillwork)}`);
console.log(`Anne Mobilstella+Laundry:     ${money(anneMobilstellaPlusLaundry)} (millwork ${money(ANNE_CLIENT_TARGETS.millwork_total_usd)} ? Dallagnese ${money(dallagnese)})`);
console.log(`Sum of room targets:          ${money(millworkTarget)}`);
check(
  "software millwork (Mobilstella+Laundry) == Anne subset",
  Math.round(softwareMillwork) === anneMobilstellaPlusLaundry,
  `${softwareMillwork} vs ${anneMobilstellaPlusLaundry}`,
);
check(
  "room package sum == subset target",
  millworkTarget === anneMobilstellaPlusLaundry,
  `${millworkTarget} vs ${anneMobilstellaPlusLaundry}`,
);

console.log("\n=== Italy public x 2.35 vs Anne (transparency - not expected exact) ===\n");
console.log("Room                  Italy publicEUR  x2.35 USD   Anne USD    Delta %");
console.log("-------------------- ------------- ----------- ----------- --------");
for (const pkg of Object.values(ANNE_ROOM_PACKAGES)) {
  if (!pkg.italy_public_eur) continue;
  const fromItaly = toCustomerUsd(pkg.italy_public_eur, EUR_TO_USD);
  const delta = fromItaly - pkg.client_usd;
  console.log(
    `${pkg.room.padEnd(20)} ${String(pkg.italy_public_eur).padStart(13)} ${money(fromItaly).padStart(11)} ${money(pkg.client_usd).padStart(11)} ${pct(delta, pkg.client_usd).padStart(8)}`,
  );
}

console.log("\n=== Full Anne millwork (includes Dallagnese - not in this Mobilstella CSV) ===\n");
console.log(`Anne millwork total:  ${money(ANNE_CLIENT_TARGETS.millwork_total_usd)}`);
console.log(`Anne installation:    ${money(ANNE_CLIENT_TARGETS.installation_usd)}`);
console.log(`Anne grand total:     ${money(ANNE_CLIENT_TARGETS.grand_total_usd)}`);
console.log(
  `Software coverage:    ${money(softwareMillwork)} Mobilstella+Laundry  |  Dallagnese ${money(dallagnese)} not priced yet`,
);

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nMobilstella Anne validation OK - software matches Anne room/laundry sold prices.");
