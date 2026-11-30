/**
 * Plan measurement math: scale, area, and estimate handoff.
 * Run: npm run test:plan
 */
import { takeoffToEstimate } from "../src/takeoff/estimate-bridge";
import { formatLength, formatArea, totalRows } from "../src/takeoff/format";
import {
  arrowHead,
  calibrationScale,
  cloudPolyline,
  measureMarkup,
  polygonArea,
  polylineLength,
  presetScale,
  topHit,
} from "../src/takeoff/geometry";
import { parseTakeoffFile } from "../src/takeoff/session";
import type { Markup } from "../src/takeoff/types";

let failed = 0;
function check(label: string, ok: boolean, detail?: string) {
  if (ok) console.log(`PASS  ${label}`);
  else {
    failed++;
    console.log(`FAIL  ${label}${detail ? `: ${detail}` : ""}`);
  }
}

const quarter = presetScale("imp-1-4");
check("quarter-inch preset is 18 pt/ft", quarter?.pointsPerUnit === 18, String(quarter?.pointsPerUnit));

const wall: Markup = {
  id: "wall",
  page: 1,
  kind: "length",
  points: [
    { x: 72, y: 360 },
    { x: 252, y: 360 },
  ],
  color: "#e11d48",
  strokeWidth: 2,
  label: "Closet width",
  layer: "Primary",
};
check("sample wall is 180 pt", polylineLength(wall.points) === 180);

const measured = measureMarkup(wall, quarter);
check("180 pt at 1/4 in = 10 ft", measured[0]?.value === 10, String(measured[0]?.value));
check("feet-inches format", formatLength(10, "ft") === `10'-0"`);

const room: Markup = {
  id: "room",
  page: 1,
  kind: "area",
  points: [
    { x: 72, y: 200 },
    { x: 252, y: 200 },
    { x: 252, y: 308 },
    { x: 72, y: 308 },
  ],
  color: "#2563eb",
  strokeWidth: 2,
  label: "Closet",
  layer: "Primary",
  depth: 8,
};
check("room area is 19440 pt²", polygonArea(room.points) === 19440);
const area = measureMarkup(room, quarter);
check("room is 60 sq ft", area[0]?.value === 60, String(area[0]?.value));
check("area format", formatArea(60, "ft") === "60 ft²");
check("8 ft depth is 480 cu ft", area[1]?.value === 480, String(area[1]?.value));

const calibrated = calibrationScale(wall.points[0], wall.points[1], 10, "ft");
check("calibration matches the preset", calibrated?.pointsPerUnit === 18);

const hit = topHit([room, wall], 1, { x: 100, y: 360 }, 4);
check("top hit prefers the later length", hit?.markup.id === "wall");

const [tip, left, right] = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 14);
const wingMid = (left.x + right.x) / 2;
check("arrow head sits behind the tip", wingMid < tip.x && Math.abs(left.y) > 1);

check("cloud has a closed outline", cloudPolyline({ x: 10, y: 10 }, { x: 80, y: 50 }).length > 8);

const counts: Markup = {
  id: "lights",
  page: 1,
  kind: "count",
  points: [
    { x: 1, y: 1 },
    { x: 2, y: 2 },
    { x: 3, y: 3 },
    { x: 4, y: 4 },
  ],
  color: "#111",
  strokeWidth: 1,
  label: "Downlight",
  layer: "Takeoff",
};
const totals = totalRows([wall, room, counts], { 1: quarter! });
const widthTotal = totals.find((row) => row.label === "Closet width");
const lightTotal = totals.find((row) => row.kind === "count");
check("grouped length total", widthTotal?.total === 10);
check("grouped count total", lightTotal?.total === 4);

const bridge = takeoffToEstimate({
  projectName: "Sample closet",
  priceListId: "scenika-2023-10",
  markups: [wall, room, counts],
  scales: { 1: quarter! },
  lengthRole: "shelf",
});
check("estimate imports length and area", bridge.imported === 2, String(bridge.imported));
check("counts are left on the plan", bridge.skippedCounts === 1);
const shelf = bridge.request.lines.find((line) => line.role === "shelf");
const panel = bridge.request.lines.find((line) => line.role === "custom_panel_sqm");
check("shelf length is 3048 mm", shelf?.l === 3048, String(shelf?.l));
check("shelf keeps the closet room", shelf?.room === "Primary");
check("custom panel encodes 60 sq ft", panel?.h === 1000 && panel?.l === 5574, `${panel?.h}x${panel?.l}`);

const roundTrip = parseTakeoffFile(
  JSON.stringify({
    version: 1,
    fileName: "sample.pdf",
    markups: [wall],
    scales: { 1: quarter },
    layers: ["Primary"],
  }),
);
check("takeoff file round-trips", roundTrip?.markups[0]?.label === "Closet width");
check("bad takeoff file is rejected", parseTakeoffFile("{") === null);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nAll plan geometry checks passed");
