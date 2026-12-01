export type SymbolHit = { x: number; y: number };

/**
 * Find copies of a boxed symbol. `page` is grayscale, 0 white to 255 ink, row-major.
 * Coordinates are pixel centers of the matches, including the boxed symbol itself.
 */
export function matchSymbols(
  page: Uint8Array,
  width: number,
  height: number,
  box: { x: number; y: number; w: number; h: number },
  limit = 80,
): SymbolHit[] {
  const x0 = clampInt(box.x, 0, width - 1);
  const y0 = clampInt(box.y, 0, height - 1);
  const tw = clampInt(box.w, 2, 16);
  const th = clampInt(box.h, 2, 16);
  if (x0 + tw > width || y0 + th > height) return [];
  const template = new Uint8Array(tw * th);
  let ink = 0;
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const value = page[(y0 + y) * width + (x0 + x)] ?? 0;
      template[y * tw + x] = value;
      ink += value;
    }
  }
  if (ink / template.length < 12) return [];
  const hits: SymbolHit[] = [];
  const threshold = 22 * template.length;
  for (let y = 0; y + th <= height; y += 1) {
    for (let x = 0; x + tw <= width; x += 1) {
      let diff = 0;
      let over = false;
      for (let ty = 0; ty < th && !over; ty++) {
        const row = (y + ty) * width + x;
        const trow = ty * tw;
        for (let tx = 0; tx < tw; tx++) {
          diff += Math.abs(page[row + tx] - template[trow + tx]);
          if (diff > threshold) {
            over = true;
            break;
          }
        }
      }
      if (over || diff > threshold) continue;
      const cx = x + tw / 2;
      const cy = y + th / 2;
      if (hits.some((hit) => Math.abs(hit.x - cx) < tw && Math.abs(hit.y - cy) < th)) continue;
      hits.push({ x: cx, y: cy });
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}
