import { writeFileSync } from "node:fs";
import { demoBid } from "../src/ost/demo-bid";
import { quantityMap } from "../src/ost/measure";
import { BASE_VIEW } from "../src/ost/types";

const bid = demoBid();
const totals = quantityMap(bid, { viewId: BASE_VIEW, multiplied: true });
for (const condition of bid.conditions) {
  const row = totals.get(condition.id);
  console.log(`${condition.number.padStart(2, " ")}  ${condition.name.padEnd(28, " ")}  q1 ${row?.q1 ?? 0}  objects ${row?.objects ?? 0}`);
}
const json = `${JSON.stringify(bid, null, 2)}\n`;
writeFileSync(new URL("../public/samples/willow-residence.takeoff.json", import.meta.url), json);
writeFileSync(new URL("../public/samples/riverside-clinic.takeoff.json", import.meta.url), json);
console.log("wrote willow-residence and riverside-clinic sample files");
