/**
 * On-Screen Takeoff quantity rules.
 * Run: npm run test:ost
 */
import { sheetReaderModel } from "../src/lib/import/import-ai-config";
import { parsePageStudy } from "../src/ost/estimate-guide";
import { buildEstimatePrompt, bundledPriceBook, cabinetVolumeM3, parseCabinetTakeoff, priceCabinets, type PriceItem } from "../src/ost/price-book";
import { readSheetLabel } from "../src/ost/auto-name";
import { buildSheetPrompt, parseConditionTakeoff, parseSheetRead, resolveScale } from "../src/ost/sheet-read";
import { matchSymbols } from "../src/ost/autocount";
import { chooseHit, clampDelta, clampPoint, cleanPoints, conditionQuantities, estimateRows, formatFeet, jobTotal, parseMeasure, polygonsOverlap, ringInside, rotatePoints, simplifyRing, snapAngle, splitPolygon, splitPolyline } from "../src/ost/measure";
import { paintOverlay } from "../src/ost/overlay";
import { applyAiToBid } from "../src/ost/apply-ai";
import { createBid } from "../src/ost/project";
import { freshObject } from "../src/ost/store";
import type { TakeoffObject, Zone } from "../src/ost/types";
import { BASE_VIEW } from "../src/ost/types";

let failed = 0;

function check(name: string, actual: number, expected: number, tol = 0.02) {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tol) {
    failed += 1;
    console.error(`FAIL ${name}: got ${actual}, expected ${expected}`);
  } else {
    console.log(`ok   ${name}`);
  }
}

function assert(name: string, ok: boolean) {
  if (!ok) {
    failed += 1;
    console.error(`FAIL ${name}`);
  } else {
    console.log(`ok   ${name}`);
  }
}

const split = splitPolygon(
  [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ],
  { x: 5, y: -1 },
  { x: 5, y: 11 },
);
assert("split polygon", !!split && split[0].length >= 3 && split[1].length >= 3);

const cut = splitPolyline(
  [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ],
  { x: 4, y: 0 },
);
assert("split line", !!cut && cut[0].length === 2 && cut[1].length === 2);

const simple = simplifyRing(
  [
    { x: 0, y: 0 },
    { x: 5, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ],
  0.5,
);
assert("simplify colinear", simple.length === 4);

const bid = createBid("Test", "imperial");
const page = bid.pages[0];
page.scale = { label: "test", style: "architectural", pointsPerUnit: 10, verified: true };
const wall = bid.conditions.find((item) => item.style === "linear")!;
const floor = bid.conditions.find((item) => item.name === "Floor slab")!;
const ceiling = bid.conditions.find((item) => item.grid)!;
wall.quantity1 = "length";
wall.unit1 = "LF";
wall.quantity2 = "areaBothSides";
wall.unit2 = "SF";
wall.quantity3 = "volume";
wall.unit3 = "CF";
wall.height = 8;
wall.thickness = 0.5;

const line: TakeoffObject = freshObject({
  id: "line-1",
  conditionId: wall.id,
  pageId: page.id,
  viewId: BASE_VIEW,
  areaId: "",
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ],
});
bid.objects.push(line);

let qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, multiplied: true });
check("linear length", qty.q1, 10);
check("both sides", qty.q2, 160);
check("linear volume", qty.q3, 40);

wall.slopeRise = 1;
wall.slopeRun = 12;
wall.roundTo = 1;
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, multiplied: true });
check("sloped length rounds up", qty.q1, 11);
wall.slopeRise = 0;
wall.roundTo = 0;

const slab: TakeoffObject = freshObject({
  id: "slab-1",
  conditionId: floor.id,
  pageId: page.id,
  viewId: BASE_VIEW,
  areaId: "",
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ],
  backouts: [[
    { x: 25, y: 25 },
    { x: 75, y: 25 },
    { x: 75, y: 75 },
    { x: 25, y: 75 },
  ]],
});
floor.quantity1 = "area";
floor.unit1 = "SF";
floor.quantity2 = "areaIgnoreBackout";
floor.unit2 = "SF";
floor.thickness = 0.5;
floor.quantity3 = "volume";
floor.unit3 = "CF";
bid.objects.push(slab);
qty = conditionQuantities(bid, floor.id, { viewId: BASE_VIEW, multiplied: true });
check("net area", qty.q1, 75);
check("gross area", qty.q2, 100);
check("slab volume", qty.q3, 37.5);

const tile: TakeoffObject = freshObject({
  id: "tile-1",
  conditionId: ceiling.id,
  pageId: page.id,
  viewId: BASE_VIEW,
  areaId: "",
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ],
  gridOffset: { x: -10, y: -10 },
});
ceiling.quantity1 = "tileCountAverage";
ceiling.unit1 = "EA";
ceiling.quantity2 = "tileCountVisible";
ceiling.unit2 = "EA";
ceiling.quantity3 = "gridLength";
ceiling.unit3 = "LF";
ceiling.tileW = 2;
ceiling.tileH = 2;
bid.objects.push(tile);
qty = conditionQuantities(bid, ceiling.id, { viewId: BASE_VIEW, multiplied: true });
check("average tiles", qty.q1, 25);
check("visible tiles", qty.q2, 25);
check("grid length", qty.q3, 80);

const zone: Zone = {
  id: "z1",
  name: "Deduct",
  layerId: bid.layers[0].id,
  color: "#7c3aed",
  negative: true,
  pageId: page.id,
  points: [
    { x: -10, y: -10 },
    { x: 120, y: -10 },
    { x: 120, y: 20 },
    { x: -10, y: 20 },
  ],
  notes: "",
};
bid.zones.push(zone);
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, multiplied: true });
check("negative zone", qty.q1, -10);
bid.zones = [];

bid.typicals = "areas";
bid.areas.push({ id: "f1", name: "Floor 1", parentId: null });
bid.typicalAreas.push({ id: "unit", name: "Unit A", counts: { f1: 4 } });
line.areaId = "unit";
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, pageId: page.id, multiplied: false });
check("typical page is unmultiplied", qty.q1, 10);
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, multiplied: true });
check("typical repeats", qty.q1, 40);
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, areaId: "f1", multiplied: true });
check("typical in one area", qty.q1, 40);

const windowCond = bid.conditions.find((item) => item.style === "attachment")!;
windowCond.quantity1 = "shapeArea";
windowCond.unit1 = "SF";
windowCond.shapeW = 4;
windowCond.shapeH = 4;
windowCond.backoutFromParent = true;
wall.quantity1 = "areaBothSides";
wall.unit1 = "SF";
line.areaId = "";
bid.typicals = "none";
bid.objects.push(
  freshObject({
    id: "win-1",
    conditionId: windowCond.id,
    pageId: page.id,
    viewId: BASE_VIEW,
    areaId: "",
    points: [{ x: 40, y: 0 }],
    parentObjectId: line.id,
  }),
);
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, multiplied: true });
check("window backs out of wall area", qty.q1, 160 - 16);

wall.priceMaterial = 10;
wall.manualQty1 = null;
wall.quantity1 = "length";
wall.unit1 = "LF";
bid.objects = bid.objects.filter((item) => item.id !== "win-1");
const rows = estimateRows(bid, BASE_VIEW);
const wallRow = rows.find((row) => row.condition.id === wall.id)!;
check("estimate extension", wallRow.total, 100);
check("markup", jobTotal([wallRow], 10), 110);

page.repeats = 4;
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, multiplied: true });
check("repeating page multiplies the worksheet", qty.q1, 40);
page.repeatAreaIds = ["area-a", "area-a", "area-b", "area-b"];
line.areaId = "area-a";
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, areaId: "area-a", multiplied: true });
check("repeating page assigned to one area", qty.q1, 20);
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, multiplied: true });
check("repeating page across all areas", qty.q1, 40);
bid.typicals = "areas";
qty = conditionQuantities(bid, wall.id, { viewId: BASE_VIEW, multiplied: true });
check("typical areas leave repeating pages alone", qty.q1, 10);
bid.typicals = "none";
page.repeats = 1;
line.areaId = "";

const snapped = snapAngle({ x: 0, y: 0 }, { x: 10, y: 10 }, 90);
check("90 degree snap x", snapped.x, 0, 0.01);
check("90 degree snap y", snapped.y, Math.hypot(10, 10), 0.01);
const flat = snapAngle({ x: 0, y: 0 }, { x: 10, y: 0.1 }, 15);
check("15 degree snap stays horizontal", flat.y, 0, 0.01);
const turned = rotatePoints([{ x: 10, y: 0 }], 90, { x: 0, y: 0 });
check("rotate 90 x", turned[0].x, 0, 0.01);
check("rotate 90 y", turned[0].y, 10, 0.01);

const offSheet = clampPoint({ x: -20, y: 500 }, 100, 80);
check("clamp x", offSheet.x, 0);
check("clamp y", offSheet.y, 80);
const slide = clampDelta([[{ x: 90, y: 10 }, { x: 100, y: 20 }]], 40, -30, 100, 80);
check("drag stops at the sheet edge", slide.x, 0);
check("drag stops at the top", slide.y, -10);
const collapsed = cleanPoints([{ x: 0, y: 0 }, { x: 0.2, y: 0 }, { x: 10, y: 0 }], 1);
assert("duplicate points collapse", collapsed.length === 2);
const closedWall = cleanPoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 0 }], 1, false);
assert("a wall that returns to its start keeps the last segment", closedWall.length === 4);

const outside = [
    { x: 200, y: 200 },
    { x: 240, y: 200 },
    { x: 240, y: 240 },
    { x: 200, y: 240 },
  ];
const slabObject = bid.objects.find((item) => item.id === "slab-1");
if (slabObject) {
  slabObject.backouts.push(outside);
  qty = conditionQuantities(bid, floor.id, { viewId: BASE_VIEW, multiplied: true });
  check("backout outside the area is ignored", qty.q1, 75);
  assert("outside ring is rejected", !ringInside(outside, slabObject.points));
}

const lineHit = chooseHit([
  { kind: "area", id: "slab", distance: 0, area: 10000, order: 2, vertexRing: -1, vertexIndex: -1 },
  { kind: "linear", id: "wall", distance: 2, area: 0, order: 1, vertexRing: -1, vertexIndex: -1 },
  { kind: "count", id: "door", distance: 3, area: 0, order: 3, vertexRing: -1, vertexIndex: -1 },
]);
assert("a symbol wins over a line and an area", lineHit?.id === "door");
const inner = chooseHit([
  { kind: "area", id: "building", distance: 0, area: 5000, order: 4, vertexRing: -1, vertexIndex: -1 },
  { kind: "area", id: "room", distance: 0, area: 400, order: 1, vertexRing: -1, vertexIndex: -1 },
]);
assert("the inner area wins the overlap", inner?.id === "room");
const sameLine = chooseHit([
  { kind: "linear", id: "older", distance: 2, area: 0, order: 1, vertexRing: -1, vertexIndex: -1 },
  { kind: "linear", id: "newer", distance: 2, area: 0, order: 5, vertexRing: -1, vertexIndex: -1 },
]);
assert("the later line wins a tie", sameLine?.id === "newer");

const box = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];
const beside = [
  { x: 20, y: 0 },
  { x: 30, y: 0 },
  { x: 30, y: 10 },
  { x: 20, y: 10 },
];
const inside = [
  { x: 2, y: 2 },
  { x: 4, y: 2 },
  { x: 4, y: 4 },
  { x: 2, y: 4 },
];
assert("separate zones do not overlap", !polygonsOverlap(box, beside));
assert("a zone inside another overlaps", polygonsOverlap(box, inside));

const counted = bid.conditions.find((item) => item.style === "count") ?? bid.conditions.find((item) => item.style === "attachment")!;
counted.style = "count";
counted.quantity1 = "count";
counted.unit1 = "EA";
bid.objects.push(freshObject({ id: "door-pos", conditionId: counted.id, pageId: page.id, viewId: BASE_VIEW, areaId: "", points: [{ x: 10, y: 10 }] }));
bid.objects.push(freshObject({ id: "door-neg", conditionId: counted.id, pageId: page.id, viewId: BASE_VIEW, areaId: "", points: [{ x: 20, y: 10 }], negative: true }));
qty = conditionQuantities(bid, counted.id, { viewId: BASE_VIEW, multiplied: true });
check("one negative count cancels one positive", qty.q1, 0);

const pixels = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
const added = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255]);
paintOverlay(pixels, added);
assert("overlay keeps a blank pixel white", pixels[0] === 255 && pixels[1] === 255);
assert("overlay paints a removed line red", pixels[4] > 180 && pixels[6] < 80);
assert("overlay paints an added line blue", pixels[10] > 180 && pixels[8] < 80);

const titled = readSheetLabel(
  [
    { text: "FLOOR PLAN", x: 80, y: 90 },
    { text: "A-101", x: 82, y: 96 },
    { text: "note", x: 10, y: 10 },
  ],
  100,
  100,
);
assert("title block sheet number is read", titled?.sheet === "A-101" && titled.name === "FLOOR PLAN");
const quarter = resolveScale("architectural", "1/4\" = 1'-0\"");
assert("quarter-inch scale is 18 points per foot", quarter != null && Math.abs(quarter.pointsPerUnit - 18) < 0.01);
const hundred = resolveScale("", "1:100");
assert("1:100 is a metric scale", hundred?.style === "metric" && hundred.label === "1:100");
const read = parseSheetRead('{"sheet":"A1.2","name":"Floor plan","scaleStyle":"architectural","scaleLabel":"1/4\\" = 1\'-0\\"","symbols":[{"name":"Door","x":0.2,"y":0.4},{"name":"Door","x":0.21,"y":0.41}]}');
assert("sheet reader keeps the title and one door", read.sheet === "A1.2" && read.name === "Floor plan" && read.scale?.label === "1/4\" = 1'-0\"" && read.symbols.length === 1);
const wallPrompt = buildSheetPrompt("imperial", [{ id: "wall", name: "Exterior wall", style: "linear" }]);
assert("the prompt names only the selected wall", wallPrompt.includes("Exterior wall") && wallPrompt.includes("id wall") && wallPrompt.includes("centerline") && !wallPrompt.includes("Ceiling"));
const aiBid = createBid("AI house", "imperial");
const aiWall = aiBid.conditions.find((item) => item.style === "linear");
const aiPage = aiBid.pages[0];
const aiAdded = aiWall && aiPage ? applyAiToBid(aiBid, {
  pageId: aiPage.id,
  viewId: BASE_VIEW,
  areaId: "",
  read: { sheet: "", name: "", scale: null, symbols: [], traces: [{ id: aiWall.id, paths: [[{ x: 0.1, y: 0.2 }, { x: 0.4, y: 0.2 }]] }] },
}) : 0;
assert("ai takeoff is tagged and sits on the AI layer", aiAdded === 1 && aiBid.objects.some((item) => item.ai) && aiBid.layers.some((layer) => layer.name === "AI"));
const traced = parseConditionTakeoff(JSON.stringify({
  sheet: "A1",
  name: "Plan",
  scaleStyle: "",
  scaleLabel: "",
  takeoff: [
    { id: "wall", paths: [[{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }]] },
    { id: "other", paths: [[{ x: 0.1, y: 0.2 }, { x: 0.2, y: 0.2 }]] },
  ],
}), [{ id: "wall", name: "Exterior wall", style: "linear" }]);
assert("only the selected wall is applied", traced.traces.length === 1 && traced.traces[0].id === "wall" && traced.traces[0].paths[0].length === 2);
const wrapped = parseConditionTakeoff(`Thinking about the walls first.\n{"sheet":"A2","name":"Plan","takeoff":[{"id":"wall","paths":[[{"x":0.2,"y":0.2},{"x":0.8,"y":0.2}]]}]}`, [{ id: "wall", name: "Exterior wall", style: "linear" }]);
assert("a note before the JSON still keeps the wall", wrapped.traces.length === 1 && wrapped.traces[0].paths[0][1].x === 0.8);

const scan = new Uint8Array(20 * 8);
for (const origin of [1, 12]) {
  for (let y = 1; y < 4; y++) for (let x = 0; x < 3; x++) scan[(y * 20) + origin + x] = 200;
}
const found = matchSymbols(scan, 20, 8, { x: 1, y: 1, w: 3, h: 3 });
assert("auto count finds both copies of a symbol", found.length === 2);

check("1200 is 12 feet 0 inches", parseMeasure("1200", "imperial") ?? NaN, 12, 1e-12);
check("8 is 8 inches", parseMeasure("8", "imperial") ?? NaN, 8 / 12, 1e-12);
check("800 is 8 feet", parseMeasure("800", "imperial") ?? NaN, 8, 1e-12);
check("806 is 8 feet 6 inches", parseMeasure("806", "imperial") ?? NaN, 8.5, 1e-12);
check("824 carries 24 inches", parseMeasure("824", "imperial") ?? NaN, 10, 1e-12);
check("1010 is 10 feet 10 inches", parseMeasure("1010", "imperial") ?? NaN, 10 + 10 / 12, 1e-12);
check("710.25 is 7 feet 10.25 inches", parseMeasure("710.25", "imperial") ?? NaN, 7 + 10.25 / 12, 1e-12);
check("marked feet and inches still work", parseMeasure("8' 6\"", "imperial") ?? NaN, 8.5, 1e-9);
check("metric 1200 is 1.2 meters", parseMeasure("1200", "metric") ?? NaN, 1.2, 1e-12);
check("metric 100 is 100 millimeters", parseMeasure("100", "metric") ?? NaN, 0.1, 1e-12);
assert("12 feet displays as 12' 00\"", formatFeet(12) === "12' 00\"");
assert("8 inches displays as 0' 08\"", formatFeet(8 / 12) === "0' 08\"");
assert("8 feet 6 inches displays as 8' 06\"", formatFeet(8.5) === "8' 06\"");

const sheetKeys = ["SHEET_AI_PROVIDER", "OPENAI_MODEL_SHEET", "OPENAI_REASONING_EFFORT_SHEET", "ANTHROPIC_MODEL", "ANTHROPIC_API_KEY", "GEMINI_MODEL", "GEMINI_API_KEY", "GOOGLE_API_KEY"];
const savedSheetEnv = new Map(sheetKeys.map((key) => [key, process.env[key]]));
function useSheetEnv(values: Record<string, string | undefined>) {
  for (const key of sheetKeys) delete process.env[key];
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) process.env[key] = value;
  }
}
useSheetEnv({});
{
  const reader = sheetReaderModel();
  assert("sheet reader defaults to openai luna", reader.provider === "openai" && reader.model === "gpt-6-luna" && reader.effort === "none");
}
useSheetEnv({ SHEET_AI_PROVIDER: "claude", OPENAI_MODEL_SHEET: "gpt-6-luna", ANTHROPIC_API_KEY: "test-key", ANTHROPIC_MODEL: "claude-sonnet-4-6" });
{
  const reader = sheetReaderModel();
  assert("claude provider keeps a claude model", reader.provider === "claude" && reader.model === "claude-sonnet-4-6" && reader.apiKey === "test-key");
}
useSheetEnv({ SHEET_AI_PROVIDER: "gemini", OPENAI_MODEL_SHEET: "gpt-6-luna", GEMINI_API_KEY: "test-gemini" });
{
  const reader = sheetReaderModel();
  assert("gemini provider keeps a gemini model", reader.provider === "gemini" && reader.model === "gemini-2.5-flash" && reader.apiKey === "test-gemini");
}
useSheetEnv({ SHEET_AI_PROVIDER: "openai", OPENAI_MODEL_SHEET: "gpt-6.1-sol" });
{
  const reader = sheetReaderModel();
  assert("an explicit sheet model is used for openai", reader.provider === "openai" && reader.model === "gpt-6.1-sol" && reader.effort === "low");
}
const catalog = bundledPriceBook();
const sink = priceCabinets(catalog.items, [{ code: "SB", widthIn: 24, qty: 1, detail: "1 door", evidence: "2'-0\"" }]);
assert("one 24 inch sink base matches the workbook", Math.abs(sink.euro - 118.87264) < 1e-4 && Math.abs(sink.markedUpUsd - 158.33835648) < 1e-4);
assert("services follow the workbook percents of the marked-up price", Math.abs(sink.shopDrawingsUsd - sink.markedUpUsd * 0.125) < 1e-9 && Math.abs(sink.installationUsd - sink.markedUpUsd * 0.55) < 1e-9 && Math.abs(sink.punchListUsd - sink.markedUpUsd * 0.139) < 1e-9 && Math.abs(sink.installedUsd - (sink.markedUpUsd + sink.distributionUsd + sink.installationUsd + sink.punchListUsd)) < 1e-6);
assert("the workbook volume uses catalog height and depth", Math.abs(sink.volumeM3 - cabinetVolumeM3(30, 24, 24.875, 1)) < 1e-9 && Math.abs(sink.volumeM3 - 0.293491833333) < 1e-9);
const shipped = priceCabinets(catalog.items, [{ code: "sink base", widthIn: 24, qty: 1, detail: "1 door", evidence: "" }], { copies: 2, transportUsd: 100 });
assert("a named sink base still uses the catalog price", shipped.lines[0]?.euroEach === 112.144);
const mixedGroups = priceCabinets(catalog.items, [
  { code: "SB", widthIn: 24, qty: 1, detail: "1 door", evidence: "", group: "1" },
  { code: "SB", widthIn: 24, qty: 1, detail: "1 door", evidence: "", group: "4", skipVolume: true },
]);
assert("each cabinet can use its own price group", mixedGroups.lines[0]?.euroEach === 112.144 && mixedGroups.lines[0]?.group === "1" && mixedGroups.lines[1]?.euroEach === 165.608 && mixedGroups.lines[1]?.group === "4" && mixedGroups.volumeM3 === cabinetVolumeM3(30, 24, 24.875, 1));
assert("shipping is shared across the copies", Math.abs(shipped.transportUsd - 50) < 1e-6 && Math.abs(shipped.proposalUsd - (shipped.markedUpUsd + 50) * 2) < 1e-4);
const doorChoice: PriceItem[] = [
  { family: "kitchen", code: "B", nominal: "24", name: "base", detail: "1 door + 1 drawer", heightIn: 30, widthIn: 24, depthIn: 24, prices: { "1": 200 } },
  { family: "kitchen", code: "B", nominal: "24", name: "base", detail: "1 door", heightIn: 30, widthIn: 24, depthIn: 24, prices: { "1": 100 } },
];
const oneDoor = priceCabinets(doorChoice, [{ code: "B", widthIn: 24, qty: 1, detail: "1 door", evidence: "" }]);
assert("one door does not take the drawer price", oneDoor.lines[0]?.euroEach === 100);
const parsed = parseCabinetTakeoff(JSON.stringify({ items: [{ code: "SB", widthIn: "2'-0\"", qty: 1, detail: "1 door" }] }));
assert("a feet-inch width becomes inches", parsed.counts[0]?.widthIn === 24 && parsed.counts[0]?.code === "SB");
let emptyCount = false;
try { parseCabinetTakeoff("{}"); } catch { emptyCount = true; }
assert("a reply with no cabinet count is rejected", emptyCount);
const unknown = priceCabinets(catalog.items, [{ code: "ZZ", widthIn: 24, qty: 1, detail: "", evidence: "" }]);
assert("an unknown code is named as unknown", unknown.lines.length === 0 && unknown.unmatched[0]?.reason.includes("not in the"));
const catalogWall = (height: number, depth: number) => catalog.items.find((item) => item.family === "kitchen" && item.code === "W" && item.widthIn === 36 && item.heightIn === height && item.depthIn === depth && item.detail === "2 doors");
const shallow = priceCabinets(catalog.items, [{ code: "W", widthIn: 36, heightIn: 36, depthIn: 12.875, qty: 1, detail: "2 doors", evidence: "3'-0\"" }]);
const deep = priceCabinets(catalog.items, [{ code: "W", widthIn: 36, heightIn: 36, depthIn: 24.875, qty: 1, detail: "2 doors", evidence: "3'-0\"" }]);
const tall = priceCabinets(catalog.items, [{ code: "W", widthIn: 36, heightIn: 42, depthIn: 12.875, qty: 1, detail: "2 doors", evidence: "" }]);
assert("a wall matches its own height and depth", shallow.lines[0]?.euroEach === catalogWall(36, 12.875)?.prices["1"] && deep.lines[0]?.euroEach === catalogWall(36, 24.875)?.prices["1"] && shallow.lines[0]?.euroEach !== deep.lines[0]?.euroEach);
assert("a taller wall does not reuse the shorter price", tall.lines[0]?.euroEach === catalogWall(42, 12.875)?.prices["1"] && tall.lines[0]?.euroEach !== shallow.lines[0]?.euroEach);
const noHeight = priceCabinets(catalog.items, [{ code: "W", widthIn: 36, qty: 1, detail: "2 doors", evidence: "" }]);
assert("a wall without a height is not given the first catalog row", noHeight.lines.length === 0 && noHeight.unmatched[0]?.reason.includes("needs a height"));
const doors = priceCabinets(catalog.items, [{ code: "SB", widthIn: 25, qty: 1, detail: "2 doors", evidence: "" }]);
assert("a 25 inch opening snaps to the 24 inch two-door base", doors.lines[0]?.euroEach === 126.488 && doors.lines[0]?.widthIn === 24);
const missing = priceCabinets(catalog.items, [{ code: "SB", widthIn: 50, qty: 1, detail: "", evidence: "" }]);
assert("a width outside the catalog is not priced", missing.lines.length === 0 && missing.unmatched.length === 1);
const prompt = buildEstimatePrompt("A-741", "Count the uppers only.");
assert("the estimate prompt stays on this page and keeps the custom note", prompt.system.includes("Ignore yellow") && prompt.user.includes("A-741") && prompt.user.includes("Count the uppers only."));
const parts = buildEstimatePrompt("A-741", "Count the uppers only.", undefined, 12);
assert("magnified parts are sent with the custom note", parts.user.includes("12 magnified") && parts.user.includes("Count the uppers only.") && parts.system.includes("Do not skip the page as illegible"));
assert("the estimate prompt does not fill a typical cabinet size", prompt.system.includes("Do not substitute a typical height") && prompt.system.includes("Leave depthIn out") && prompt.system.includes("Keep each elevation separate"));
const cabinetRead = parseCabinetTakeoff(JSON.stringify({
  name: "Elevation",
  items: [
    { code: "B", widthIn: 30, heightIn: 30, qty: 4, detail: "2 doors", evidence: "2'-6\" work surface; 3'-0\" base run" },
    { code: "B", widthIn: 27, heightIn: 30, qty: 2, detail: "2 doors + 2 drawers", evidence: "2'-3\" each" },
    { code: "W", widthIn: 27, heightIn: 30, qty: 4, detail: "2 doors", evidence: "" },
  ],
}));
assert("a run dimension and a missing size are not priced, and a door plus drawer stays a door-and-drawer base", cabinetRead.counts.length === 1 && cabinetRead.counts[0]?.code === "B+D" && cabinetRead.counts[0]?.qty === 2 && cabinetRead.skipped.length === 2);
const study = parsePageStudy(JSON.stringify({
  pageKind: "elevations",
  summary: "Two kitchens",
  areas: [{ name: "Type A", where: "left" }, { name: "Type B", where: "right" }],
  cabinets: [
    { code: "B", widthIn: 36, qty: 1, detail: "1 door + 1 drawer", evidence: "3'-0\" wide", where: "Type A" },
    { code: "W", widthIn: 30, qty: 4, detail: "2 doors", evidence: "3'-0\" base run", where: "both" },
  ],
  questions: [],
}));
assert("a page study keeps each elevation and drops a run that was called a cabinet", study.areas.length === 2 && study.cabinets.length === 1 && study.cabinets[0]?.code === "B+D" && study.questions.some((question) => question.includes("base run")));
for (const [key, value] of savedSheetEnv) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("ost quantities ok");
