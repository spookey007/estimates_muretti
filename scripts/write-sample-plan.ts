/**
 * Builds the two-page sample closet plan used by the Plans tab.
 * Run: npx tsx scripts/write-sample-plan.ts
 */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const root = dirname(fileURLToPath(import.meta.url));
const dest = join(root, "../public/samples/sample-closet-plan.pdf");

const PAGE_W = 612;
const PAGE_H = 792;

function top(y: number): number {
  return PAGE_H - y;
}

async function main() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.08, 0.12, 0.18);
  const wall = rgb(0.12, 0.2, 0.32);
  const light = rgb(0.75, 0.55, 0.1);

  const page = doc.addPage([PAGE_W, PAGE_H]);
  page.drawText("SAMPLE CLOSET PLAN", { x: 72, y: top(64), size: 18, font: bold, color: ink });
  page.drawText('Scale 1/4" = 1\'-0"    Closet is 10\'-0" wide by 6\'-0" deep', {
    x: 72,
    y: top(88),
    size: 11,
    font,
    color: ink,
  });
  page.drawText("Calibrate the dimension line, or choose the 1/4 inch preset.", {
    x: 72,
    y: top(108),
    size: 10,
    font,
    color: rgb(0.35, 0.42, 0.5),
  });

  // Viewport top-left rectangle: x=72, y=200, w=180, h=108.
  const rectX = 72;
  const rectTop = 200;
  const rectW = 180;
  const rectH = 108;
  page.drawRectangle({
    x: rectX,
    y: top(rectTop + rectH),
    width: rectW,
    height: rectH,
    borderColor: wall,
    borderWidth: 2.2,
  });
  page.drawText("Closet", {
    x: rectX + 58,
    y: top(rectTop + 62),
    size: 12,
    font: bold,
    color: ink,
  });

  const dimY = top(360);
  page.drawLine({
    start: { x: 72, y: dimY },
    end: { x: 252, y: dimY },
    thickness: 1.2,
    color: ink,
  });
  page.drawLine({ start: { x: 72, y: dimY - 6 }, end: { x: 72, y: dimY + 6 }, thickness: 1, color: ink });
  page.drawLine({ start: { x: 252, y: dimY - 6 }, end: { x: 252, y: dimY + 6 }, thickness: 1, color: ink });
  page.drawText('10\'-0"  (180 pt)', {
    x: 110,
    y: dimY - 16,
    size: 11,
    font: bold,
    color: ink,
  });

  const lights = [
    { x: 110, y: top(240) },
    { x: 180, y: top(240) },
    { x: 110, y: top(280) },
    { x: 180, y: top(280) },
  ];
  lights.forEach((point, index) => {
    page.drawCircle({ x: point.x, y: point.y, size: 7, borderColor: light, borderWidth: 1.4 });
    page.drawText(String(index + 1), {
      x: point.x - 3,
      y: point.y - 18,
      size: 8,
      font,
      color: light,
    });
  });
  page.drawText("Four downlights — use Count", {
    x: 72,
    y: top(420),
    size: 10,
    font,
    color: rgb(0.35, 0.42, 0.5),
  });

  const pageTwo = doc.addPage([PAGE_W, PAGE_H]);
  pageTwo.drawText("PAGE 2  ·  metric detail", { x: 72, y: top(64), size: 18, font: bold, color: ink });
  pageTwo.drawText("This sheet is drawn at 1:50. A scale does not carry over until you apply it.", {
    x: 72,
    y: top(92),
    size: 11,
    font,
    color: ink,
  });
  const metric = ((1000 / 50) / 25.4) * 72 * 5;
  pageTwo.drawLine({
    start: { x: 72, y: top(180) },
    end: { x: 72 + metric, y: top(180) },
    thickness: 1.4,
    color: wall,
  });
  pageTwo.drawText("5.00 m at 1:50", {
    x: 72,
    y: top(168),
    size: 11,
    font: bold,
    color: ink,
  });

  mkdirSync(dirname(dest), { recursive: true });
  const bytes = await doc.save();
  const { writeFileSync } = await import("node:fs");
  writeFileSync(dest, bytes);
  console.log(`Wrote ${dest}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
