/**
 * Validate Muretti commercial billing path vs Anne sold prices.
 * Run: npm run test:billing
 */
import { readFileSync, existsSync } from "fs";
import { join, resolve } from "path";
import { spawnSync } from "child_process";
import {
  ANNE_INSTALL_USD,
  ANNE_INTERNAL_LIST_EUR,
} from "../src/data/commercial-rules";
import { buildEstimate } from "../src/lib/engine/price";
import { parseInternalCommercialCsv } from "../src/lib/import/parse-internal-commercial-csv";
import { parseItalyMobilstellaText } from "../src/lib/import/parse-italy-mobilstella";
import {
  internalCommercialToRequest,
  italyQuotesToRequest,
} from "../src/lib/import/vendor-quote-to-request";
import { parseCsvRequest } from "../src/lib/parsers/parse-request";

function mobilstellaLaundryTarget(): number {
  return (
    ANNE_INTERNAL_LIST_EUR.foyer.client_usd +
    ANNE_INTERNAL_LIST_EUR.linen.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed2.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed3.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed4.client_usd +
    ANNE_INTERNAL_LIST_EUR.laundry.client_usd
  );
}

let failed = 0;
function check(label: string, ok: boolean, detail?: string) {
  if (ok) console.log(`PASS  ${label}`);
  else {
    failed++;
    console.log(`FAIL  ${label}${detail ? `: ${detail}` : ""}`);
  }
}

console.log("=== 1) Internal commercial CSV -> exact Anne sold ===\n");
const csvPath = join(
  process.cwd(),
  "public",
  "templates",
  "mobilstella",
  "anne-internal-commercial.csv",
);
const parsed = parseInternalCommercialCsv(readFileSync(csvPath, "utf-8"));
const { request, warnings } = internalCommercialToRequest(parsed, {
  project_name: "Anne Internal test",
  include_install: false,
  include_dallagnese: false,
});
const est = buildEstimate(request);
const target = mobilstellaLaundryTarget();
console.log("Warnings:", warnings);
console.log(
  "Rooms:",
  request.lines
    .map((l) => `${l.product_code}=EUR${l.list_price_eur}`)
    .join(" | "),
);
console.log(`Total USD ${est.total_net} vs Anne ${target}`);
check(
  "Internal CSV total == Anne Mobilstella+Laundry",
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

const withInstall = internalCommercialToRequest(parsed, {
  project_name: "Anne + install",
  include_install: true,
  include_dallagnese: false,
});
const estInstall = buildEstimate(withInstall.request);
check(
  "with install == millwork subset + install",
  estInstall.total_net === target + ANNE_INSTALL_USD,
  String(estInstall.total_net),
);

const withDall = internalCommercialToRequest(parsed, {
  project_name: "Anne full millwork",
  include_install: false,
  include_dallagnese: true,
});
const estDall = buildEstimate(withDall.request);
const fullMillwork =
  target +
  ANNE_INTERNAL_LIST_EUR.her.client_usd +
  ANNE_INTERNAL_LIST_EUR.his.client_usd;
check(
  "with Dallagnese == Anne millwork $76027",
  estDall.total_net === fullMillwork,
  `${estDall.total_net} vs ${fullMillwork}`,
);

console.log("\n=== 2) Italy PDFs + Anne Internal overlay -> exact sold ===\n");
const italyDir = resolve(
  process.cwd(),
  "..",
  "additional_data",
  "training_templates",
  "02_mobilstella_anne",
  "02_italy_quotes_eur",
);
const italyFiles = [
  "anne_mobilstella_foyer_italy_public_2026-05-20.pdf",
  "anne_mobilstella_linen_italy_public_2026-05-20.pdf",
  "anne_mobilstella_bedroom2_italy_public_2026-05-20.pdf",
  "anne_mobilstella_bedroom3_italy_public_2026-05-20.pdf",
  "anne_mobilstella_bedroom4_italy_public_2026-05-20.pdf",
];

const quotes = [];
for (const name of italyFiles) {
  const pdfPath = join(italyDir, name);
  check(`Italy file exists ${name}`, existsSync(pdfPath));
  if (!existsSync(pdfPath)) continue;
  const txt = spawnSync("pdftotext", ["-layout", pdfPath, "-"], {
    encoding: "utf-8",
    maxBuffer: 10 * 1024 * 1024,
  });
  check(`pdftotext ${name}`, txt.status === 0, txt.stderr?.toString());
  if (txt.status !== 0) continue;
  const q = parseItalyMobilstellaText(txt.stdout || "");
  console.log(
    `  ${q.reference}: PUBLIC ${q.public_price_eur} NET ${q.net_price_eur} lines ${q.lines.length}`,
  );
  check(`PUBLIC found ${name}`, q.public_price_eur != null && q.public_price_eur > 0);
  quotes.push(q);
}

if (quotes.length === 5) {
  const italyAnne = italyQuotesToRequest(quotes, {
    project_name: "Italy + Anne overlay",
    mode: "room_billing",
    use_anne_internal_list: true,
    include_install: false,
    include_dallagnese: false,
  });
  const estItaly = buildEstimate(italyAnne.request);
  const fiveTarget =
    ANNE_INTERNAL_LIST_EUR.foyer.client_usd +
    ANNE_INTERNAL_LIST_EUR.linen.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed2.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed3.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed4.client_usd;
  console.log(`Italy+overlay total $${estItaly.total_net} vs 5-room Anne $${fiveTarget}`);
  check(
    "Italy+Anne overlay == 5 closet sold totals",
    estItaly.total_net === fiveTarget,
    String(estItaly.total_net),
  );

  const italyRaw = italyQuotesToRequest(quotes, {
    project_name: "Italy PUBLIC only",
    mode: "room_billing",
    use_anne_internal_list: false,
    include_install: false,
    include_dallagnese: false,
  });
  const estRaw = buildEstimate(italyRaw.request);
  console.log(`Italy PUBLIC x 2.35 total $${estRaw.total_net}`);
  check("Italy PUBLIC path produces amount", estRaw.total_net > 0);
  check(
    "Italy PUBLIC differs from Anne Internal (expected)",
    estRaw.total_net !== fiveTarget,
  );
}

console.log("\n=== 3) Full client proposal CSV -> $97,849 ===\n");
const fullCsvPath = join(
  process.cwd(),
  "public",
  "templates",
  "mobilstella",
  "anne-full-client-proposal.csv",
);
const fullReq = parseCsvRequest(readFileSync(fullCsvPath, "utf-8"), {});
check("full CSV price_list mobilstella", fullReq.price_list_id === "mobilstella-kreo-2026");
check("full CSV include_install", fullReq.include_install === true);
check("full CSV install_usd 21822", fullReq.install_usd === 21822);
const fullEst = buildEstimate(fullReq);
const grand = 76027 + 21822;
check(
  "full client proposal == Anne grand total $97849",
  fullEst.total_net === grand,
  `${fullEst.total_net} vs ${grand}`,
);
check("full millwork lines + install", fullEst.lines.length === 9, String(fullEst.lines.length));

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nCommercial billing validation OK - 100% Anne sold match on billing path");
