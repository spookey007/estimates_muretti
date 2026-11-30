import { captionFor } from "@/takeoff/format";
import { arrowHead, cloudPolyline, labelBox, readSignature, signatureStrokesInBox } from "@/takeoff/geometry";
import { isReviewStamp, type Markup, type PageScale, type Point } from "@/takeoff/types";
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";

type Converter = (point: Point) => Point;

export async function exportMarkedPdf(input: {
  pdfBytes: Uint8Array;
  markups: Markup[];
  scales: Record<number, PageScale>;
  converters: Converter[];
  fileName: string;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.load(input.pdfBytes, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();

  for (const markup of input.markups) {
    const page = pages[markup.page - 1];
    const convert = input.converters[markup.page - 1];
    if (!page || !convert) continue;
    drawMarkup(page, font, markup, convert, input.scales[markup.page]);
  }

  appendSummary(doc, bold, font, input.fileName, input.markups, input.scales);
  const json = JSON.stringify({
    version: 1,
    fileName: input.fileName,
    markups: input.markups,
    scales: input.scales,
  });
  await doc.attach(new TextEncoder().encode(json), "muretti-takeoff.json", {
    mimeType: "application/json",
    description: "Muretti plan markups and quantities",
  });
  doc.setTitle(`${input.fileName} — Muretti takeoff`);
  doc.setProducer("Muretti Plans");
  return doc.save();
}

function drawMarkup(
  page: PDFPage,
  font: PDFFont,
  markup: Markup,
  convert: Converter,
  scale: PageScale | undefined,
) {
  const color = hexRgb(markup.color);
  const thickness = Math.max(0.6, markup.strokeWidth);
  const mapped = markup.points.map(convert);

  if (markup.kind === "rect" || markup.kind === "highlight") {
    if (mapped.length < 2) return;
    const box = pdfBox(mapped[0], mapped[1]);
    page.drawRectangle({
      ...box,
      borderColor: color,
      borderWidth: markup.kind === "highlight" ? 0 : thickness,
      color: markup.kind === "highlight" ? hexRgb("#facc15") : undefined,
      opacity: markup.kind === "highlight" ? 0.35 : 1,
      borderOpacity: 1,
    });
    return;
  }

  if (markup.kind === "ellipse" && mapped.length >= 2) {
    const box = pdfBox(mapped[0], mapped[1]);
    page.drawEllipse({
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      xScale: Math.max(1, box.width / 2),
      yScale: Math.max(1, box.height / 2),
      borderColor: color,
      borderWidth: thickness,
    });
    return;
  }

  if (markup.kind === "cloud" && markup.points.length >= 2) {
    strokeChain(
      page,
      cloudPolyline(markup.points[0], markup.points[1]).map(convert),
      color,
      thickness,
    );
    return;
  }

  if ((markup.kind === "text" || markup.kind === "date" || markup.kind === "name") && mapped[0]) {
    const phrase = pdfSafe(markup.text || markup.label || "Note");
    if (markup.kind === "text" && isReviewStamp(markup.text)) {
      const box = labelBox(markup);
      if (box) {
        const topLeft = convert({ x: box.x, y: box.y });
        const bottomRight = convert({ x: box.x + box.w, y: box.y + box.h });
        page.drawRectangle({
          x: Math.min(topLeft.x, bottomRight.x),
          y: Math.min(topLeft.y, bottomRight.y),
          width: Math.abs(bottomRight.x - topLeft.x),
          height: Math.abs(bottomRight.y - topLeft.y),
          borderColor: color,
          borderWidth: 1.4,
          color: rgb(1, 1, 1),
        });
      }
    }
    page.drawText(phrase, {
      x: mapped[0].x + (isReviewStamp(markup.text) ? 6 : 0),
      y: mapped[0].y,
      size: markup.kind === "text" ? 11 : 12,
      font,
      color,
    });
    if (markup.kind === "date" && markup.author) {
      page.drawText(pdfSafe(markup.author), {
        x: mapped[0].x,
        y: mapped[0].y - 13,
        size: 9,
        font,
        color,
      });
    }
    return;
  }

  if (markup.kind === "signature" && markup.points.length >= 2) {
    const strokes = signatureStrokesInBox(readSignature(markup.text), markup.points[0], markup.points[1]);
    for (const stroke of strokes) {
      strokeChain(page, stroke.map(convert), color, 1.4);
    }
    const bottom = convert({
      x: Math.min(markup.points[0].x, markup.points[1].x),
      y: Math.max(markup.points[0].y, markup.points[1].y),
    });
    page.drawText(
      pdfSafe(`${markup.author || "Signed"}${markup.createdAt ? "  " + markup.createdAt.slice(0, 10) : ""}`),
      { x: bottom.x, y: bottom.y - 12, size: 9, font, color },
    );
    return;
  }

  if (markup.kind === "count") {
    mapped.forEach((point, index) => {
      page.drawCircle({
        x: point.x,
        y: point.y,
        size: 8,
        borderColor: color,
        borderWidth: 1.4,
        color: rgb(1, 1, 1),
      });
      page.drawText(String(index + 1), {
        x: point.x - 3,
        y: point.y - 3,
        size: 8,
        font,
        color,
      });
    });
    return;
  }

  if (markup.kind === "callout" && mapped.length >= 2) {
    page.drawLine({
      start: mapped[0],
      end: mapped[1],
      thickness,
      color,
    });
    const head = arrowHead(markup.points[1], markup.points[0]).map(convert);
    strokeChain(page, [head[1], head[0], head[2]], color, thickness);
    page.drawText(pdfSafe(markup.text || markup.label || "Note"), {
      x: mapped[1].x + 4,
      y: mapped[1].y + 4,
      size: 11,
      font,
      color,
    });
    return;
  }

  if (mapped.length >= 2) {
    strokeChain(page, mapped, color, thickness);
    if (markup.kind === "area" || markup.kind === "perimeter") {
      page.drawLine({
        start: mapped[mapped.length - 1],
        end: mapped[0],
        thickness,
        color,
      });
    }
    if (markup.kind === "arrow" || markup.kind === "line") {
      const head = arrowHead(
        markup.points[markup.points.length - 2],
        markup.points[markup.points.length - 1],
      ).map(convert);
      if (markup.kind === "arrow") {
        strokeChain(page, [head[1], head[0], head[2]], color, thickness);
      }
    }
  }

  const caption = captionFor(markup, scale);
  if (caption && mapped.length) {
    const anchor = mapped[Math.min(mapped.length - 1, 1)];
    page.drawText(pdfSafe(caption), {
      x: anchor.x + 4,
      y: anchor.y + 4,
      size: 9,
      font,
      color,
    });
  }
}

function appendSummary(
  doc: PDFDocument,
  bold: PDFFont,
  font: PDFFont,
  fileName: string,
  markups: Markup[],
  scales: Record<number, PageScale>,
) {
  let page = doc.addPage([612, 792]);
  let y = 750;
  const write = (text: string, size: number, face = font, color = rgb(0.08, 0.12, 0.18)) => {
    if (y < 56) {
      page = doc.addPage([612, 792]);
      y = 750;
    }
    page.drawText(pdfSafe(text).slice(0, 110), { x: 48, y, size, font: face, color });
    y -= size + 6;
  };

  write("Muretti quantity sheet", 16, bold);
  write(fileName, 11, font, rgb(0.3, 0.38, 0.46));
  y -= 6;
  const pages = [...new Set(Object.keys(scales).map(Number))].sort((a, b) => a - b);
  if (pages.length === 0) write("Scale: not set", 10);
  for (const index of pages) {
    const scale = scales[index];
    write(`Page ${index} scale: ${scale.source} (${scale.unit})`, 10);
  }
  y -= 8;
  write("Measurements", 13, bold);
  const measured = markups.filter((markup) =>
    ["length", "area", "perimeter", "count"].includes(markup.kind),
  );
  if (measured.length === 0) write("No measurements on this sheet.", 10);
  for (const markup of measured) {
    const caption = captionFor(markup, scales[markup.page]) ?? "scale not set";
    write(
      `p.${markup.page}  ${markup.layer}  ${markup.label}  ${markup.kind}  ${caption}`,
      10,
    );
  }
}

function strokeChain(
  page: PDFPage,
  points: Point[],
  color: ReturnType<typeof rgb>,
  thickness: number,
) {
  for (let i = 1; i < points.length; i++) {
    page.drawLine({
      start: points[i - 1],
      end: points[i],
      thickness,
      color,
    });
  }
}

function pdfBox(a: Point, b: Point) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(1, Math.abs(b.x - a.x)),
    height: Math.max(1, Math.abs(b.y - a.y)),
  };
}

function hexRgb(hex: string) {
  const cleaned = hex.replace("#", "");
  const value = cleaned.length === 3
    ? cleaned.split("").map((char) => char + char).join("")
    : cleaned.padEnd(6, "0").slice(0, 6);
  const r = Number.parseInt(value.slice(0, 2), 16) / 255;
  const g = Number.parseInt(value.slice(2, 4), 16) / 255;
  const b = Number.parseInt(value.slice(4, 6), 16) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0.8,
    Number.isFinite(g) ? g : 0.1,
    Number.isFinite(b) ? b : 0.2,
  );
}

function pdfSafe(text: string): string {
  return text.replace(/[^\x09\x0A\x0D\x20-\x7E]/g, " ");
}
