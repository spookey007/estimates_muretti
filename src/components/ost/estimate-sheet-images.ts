type PdfPage = {
  getViewport: (p: { scale: number }) => { width: number; height: number; transform: number[] };
  render: (params: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number; transform: number[] }; transform?: number[] }) => { promise: Promise<void> };
};

type PdfDocument = {
  getPage: (n: number) => Promise<PdfPage>;
  destroy: () => void;
};

export type MarkBox = { x: number; y: number; w: number; h: number; points?: { x: number; y: number }[] };

export function shapeBox(points: { x: number; y: number }[]): MarkBox | null {
  if (points.length < 3) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(...xs) - x;
  const h = Math.max(...ys) - y;
  if (w < 8 || h < 8) return null;
  return { x, y, w, h, points };
}

export async function renderEstimateImages(pdfBytes: Uint8Array, pageIndex: number, plan: { width: number; height: number }, box: MarkBox | null): Promise<string[]> {
  const pdfjs = (await import("pdfjs-dist")) as unknown as {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument: (src: { data: Uint8Array }) => { promise: Promise<PdfDocument> };
  };
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const payload = new Uint8Array(pdfBytes.byteLength);
  payload.set(pdfBytes);
  const doc = await pdfjs.getDocument({ data: payload }).promise;
  try {
    const pdfPage = await doc.getPage(pageIndex);
    const base = pdfPage.getViewport({ scale: 1 });
    if (!box) return await tile(pdfPage, base.width, base.height, 0, 0, base.width, base.height, 4, 3);
    const region = {
      x: clamp((box.x / plan.width) * base.width, 0, base.width - 8),
      y: clamp((box.y / plan.height) * base.height, 0, base.height - 8),
      w: clamp((box.w / plan.width) * base.width, 8, base.width),
      h: clamp((box.h / plan.height) * base.height, 8, base.height),
    };
    const large = region.w * region.h > base.width * base.height * 0.45;
    const points = box.points && box.points.length >= 3 ? box.points : null;
    return await tile(pdfPage, base.width, base.height, region.x, region.y, region.w, region.h, large ? 2 : 1, large ? 2 : 1, points ? (context, left, top, scale, pixelW, pixelH) => maskOutside(context, points, plan, base, left, top, scale, pixelW, pixelH) : undefined);
  } finally {
    doc.destroy();
  }
}

async function tile(pdfPage: PdfPage, pageW: number, pageH: number, originX: number, originY: number, width: number, height: number, columns: number, rows: number, mask?: (context: CanvasRenderingContext2D, left: number, top: number, scale: number, pixelW: number, pixelH: number) => void): Promise<string[]> {
  const overlap = columns * rows > 1 ? 0.16 : 0;
  const span = (total: number, count: number) => total / (1 + (count - 1) * (1 - overlap));
  const tileW = span(width, columns);
  const tileH = span(height, rows);
  const scale = Math.min(2.4, 1500 / Math.max(tileW, tileH));
  const pixelW = Math.max(1, Math.round(tileW * scale));
  const pixelH = Math.max(1, Math.round(tileH * scale));
  const stepX = tileW * (1 - overlap) * scale;
  const stepY = tileH * (1 - overlap) * scale;
  const full = pdfPage.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = pixelW;
  canvas.height = pixelH;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not draw the sheet");
  const images: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const maxX = Math.max(0, pageW * scale - pixelW);
      const maxY = Math.max(0, pageH * scale - pixelH);
      const left = Math.min(originX * scale + column * stepX, maxX);
      const top = Math.min(originY * scale + row * stepY, maxY);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, pixelW, pixelH);
      await pdfPage.render({
        canvasContext: context,
        viewport: full,
        transform: [1, 0, 0, 1, -left, -top],
      }).promise;
      mask?.(context, left, top, scale, pixelW, pixelH);
      const image = (canvas.toDataURL("image/jpeg", 0.86).split(",")[1] ?? "");
      if (image.length < 1000) continue;
      images.push(image);
    }
  }
  if (!images.length) throw new Error(mask ? "The marked area did not cover the sheet" : "This sheet did not render");
  return images;
}

function maskOutside(context: CanvasRenderingContext2D, points: { x: number; y: number }[], plan: { width: number; height: number }, base: { width: number; height: number }, left: number, top: number, scale: number, pixelW: number, pixelH: number) {
  context.save();
  context.globalCompositeOperation = "destination-in";
  context.beginPath();
  points.forEach((point, index) => {
    const x = (point.x / plan.width) * base.width * scale - left;
    const y = (point.y / plan.height) * base.height * scale - top;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
  context.fill();
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, pixelW, pixelH);
  context.restore();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
