export type TextRun = { text: string; x: number; y: number };

const SHEET = /^[A-Z]{1,4}[-.\s]?\d{1,4}([.\-]\d{1,3})?$/i;

/** Read a sheet number and name from title-block text. Coordinates are from the top-left of the page. */
export function readSheetLabel(items: TextRun[], width: number, height: number): { sheet: string; name: string } | null {
  const regions = [
    (item: TextRun) => item.x > width * 0.55 && item.y > height * 0.62,
    (item: TextRun) => item.x > width * 0.55 && item.y < height * 0.22,
  ];
  for (const inside of regions) {
    const runs = items.map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text && inside(item));
    const sheet = runs.find((item) => SHEET.test(item.text));
    const name = runs
      .filter((item) => item !== sheet && item.text.length >= 4 && item.text.length <= 80 && !SHEET.test(item.text))
      .sort((a, b) => b.text.length - a.text.length)[0];
    if (sheet) return { sheet: sheet.text.replace(/\s+/g, ""), name: name?.text ?? "" };
  }
  return null;
}
