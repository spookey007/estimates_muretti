/**
 * Deterministic parser for Mobilstella Italy proforma text (pdftotext -layout).
 */

export interface ItalyQuoteLine {
  quantity: number;
  code: string;
  description: string;
  list_eur: number | null;
  l?: number;
  h?: number;
  d?: number;
}

export interface ItalyQuoteParsed {
  reference: string;
  public_price_eur: number | null;
  net_price_eur: number | null;
  discount_note: string | null;
  lines: ItalyQuoteLine[];
  warnings: string[];
}

function parseEuro(raw: string): number | null {
  const t = raw.trim().replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  // Italian format often 1.829,82 or 1829,82
  const normalized = raw.trim().replace(/\s/g, "");
  let n: number;
  if (/^\d{1,3}(\.\d{3})*,\d{2}$/.test(normalized)) {
    n = Number(normalized.replace(/\./g, "").replace(",", "."));
  } else if (/^\d+,\d{2}$/.test(normalized)) {
    n = Number(normalized.replace(",", "."));
  } else {
    n = Number(normalized.replace(",", "."));
  }
  return Number.isFinite(n) ? n : null;
}

export function parseItalyMobilstellaText(text: string): ItalyQuoteParsed {
  const warnings: string[] = [];
  const refMatch = text.match(/Riferimento:\s*(.+)/i);
  const reference = refMatch?.[1]?.trim().split(/\s{2,}/)[0]?.trim() || "Mobilstella quote";

  const publicMatch = text.match(/PUBLIC\s*PRICE\s*:?\s*([\d.,]+)/i);
  const netMatch = text.match(/NET\s*PRICE\s*:?\s*([\d.,]+)/i);
  const discountMatch = text.match(/DISCOUNT:\s*([^\n]+)/i);

  const public_price_eur = publicMatch ? parseEuro(publicMatch[1]) : null;
  const net_price_eur = netMatch ? parseEuro(netMatch[1]) : null;
  const discount_note = discountMatch?.[1]?.trim() || null;

  if (public_price_eur == null) {
    warnings.push("PUBLIC PRICE not found in Italy quote text");
  }

  const lines: ItalyQuoteLine[] = [];
  // Qty like 1,00 CODE description ... price at end
  const lineRe =
    /^(\d+),(\d+)\s+([A-Z0-9]{4,})\s+(.+?)\s+(\d+),(\d{2})\s*$/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(text)) !== null) {
    const quantity = Number(`${m[1]}.${m[2]}`);
    const code = m[3].toUpperCase();
    const description = m[4].replace(/\s+/g, " ").trim();
    const list_eur = Number(`${m[5]}.${m[6]}`);
    lines.push({
      quantity: Number.isFinite(quantity) ? quantity : 1,
      code,
      description,
      list_eur: Number.isFinite(list_eur) ? list_eur : null,
    });
  }

  // Alternate: code on line but price on far right with Italian comma (looser)
  if (lines.length === 0) {
    const looseRe = /^(\d+),(\d+)\s+([A-Z0-9]{4,})\b([\s\S]*?)(\d+),(\d{2})\s*$/gm;
    while ((m = looseRe.exec(text)) !== null) {
      const quantity = Number(`${m[1]}.${m[2]}`);
      const code = m[3].toUpperCase();
      const mid = m[4].replace(/\s+/g, " ").trim();
      const list_eur = Number(`${m[5]}.${m[6]}`);
      lines.push({
        quantity: Number.isFinite(quantity) ? quantity : 1,
        code,
        description: mid.slice(0, 80),
        list_eur: Number.isFinite(list_eur) ? list_eur : null,
      });
    }
  }

  if (lines.length === 0) {
    warnings.push("No SKU line items parsed; room total from PUBLIC PRICE still usable");
  }

  return {
    reference,
    public_price_eur,
    net_price_eur,
    discount_note,
    lines,
    warnings,
  };
}

export function parseEcadOrderText(text: string): {
  reference: string;
  total_eur: number | null;
  lines: ItalyQuoteLine[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const refMatch = text.match(/Riferimento:\s*(.+)/i);
  const reference = refMatch?.[1]?.trim().split(/\s{2,}/)[0]?.trim() || "ECAD order";
  const totalMatch = text.match(/TOTALE ORDINE[^:]*:\s*([\d.,]+)/i);
  let total_eur: number | null = null;
  if (totalMatch) {
    total_eur = Number(totalMatch[1].replace(",", "."));
    if (!Number.isFinite(total_eur)) total_eur = null;
  } else {
    warnings.push("ECAD TOTALE ORDINE not found");
  }

  const lines: ItalyQuoteLine[] = [];
  const lineRe = /^(\d+(?:\.\d+)?)\s+([A-Z0-9]{6,})\s+(.+?)\s+(\d+(?:\.\d+)?)\s*$/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(text)) !== null) {
    lines.push({
      quantity: Number(m[1]) || 1,
      code: m[2].toUpperCase(),
      description: m[3].replace(/\s+/g, " ").trim().slice(0, 80),
      list_eur: Number(m[4]),
    });
  }

  return { reference, total_eur, lines, warnings };
}
