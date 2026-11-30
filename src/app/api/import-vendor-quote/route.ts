import { buildEstimate } from "@/lib/engine/price";
import { extractPdfText } from "@/lib/import/extract-pdf-text";
import { parseInternalCommercialCsv } from "@/lib/import/parse-internal-commercial-csv";
import {
  parseEcadOrderText,
  parseItalyMobilstellaText,
} from "@/lib/import/parse-italy-mobilstella";
import {
  internalCommercialToRequest,
  italyQuotesToRequest,
  type VendorImportMode,
} from "@/lib/import/vendor-quote-to-request";
import { parseCsvRequest } from "@/lib/parsers/parse-request";
import { withSecureApi } from "@/lib/api/secure-route";
import { importPostRateLimit } from "@/lib/security/rate-limit-config";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

function pickBool(v: FormDataEntryValue | null, fallback: boolean): boolean {
  if (v == null || typeof v !== "string") return fallback;
  return v === "1" || v.toLowerCase() === "true" || v.toLowerCase() === "yes";
}

type PriceListId = "mobilstella-kreo-2026" | "scenika-2023-10";

function pickPriceList(v: FormDataEntryValue | null): PriceListId {
  const s = String(v || "").trim();
  if (s === "scenika-2023-10") return "scenika-2023-10";
  return "mobilstella-kreo-2026";
}

export const POST = withSecureApi(
  async (req) => {
    try {
      const form = await req.formData();
      const priceListId = pickPriceList(form.get("price_list_id"));
      const source = String(form.get("source") || "italy");
      const mode = (String(form.get("mode") || "room_billing") === "bom_lines"
        ? "bom_lines"
        : "room_billing") as VendorImportMode;
      const useAnneInternal = pickBool(form.get("use_anne_internal_list"), false);
      const includeInstall = pickBool(form.get("include_install"), false);
      const includeDallagnese = pickBool(form.get("include_dallagnese"), false);
      const projectName =
        String(form.get("project_name") || "").trim() || undefined;

      const files = form.getAll("file").filter((f) => typeof f !== "string") as File[];
      if (files.length === 0) {
        return NextResponse.json({ error: "Upload at least one file" }, { status: 400 });
      }

      if (priceListId === "scenika-2023-10" && source !== "estimate_csv") {
        return NextResponse.json(
          {
            error:
              "SCENIKA billing uses an estimate CSV (line_id, room, role, …).",
          },
          { status: 400 },
        );
      }

      // Estimate CSV (SCENIKA today; also usable for Mobilstella if selected)
      if (source === "estimate_csv") {
        const file = files[0];
        const text = await file.text();
        const request = parseCsvRequest(text, {
          price_list_id: priceListId,
          project_name: projectName,
        });
        if (projectName) request.project_name = projectName;
        request.price_list_id = priceListId;
        const estimate = buildEstimate(request);
        return NextResponse.json({
          request,
          estimate,
          warnings: [],
          source: "estimate_csv",
          price_list_id: priceListId,
        });
      }

      if (source === "internal_csv") {
        const file = files[0];
        const text = await file.text();
        const parsed = parseInternalCommercialCsv(text);
        const { request, warnings } = internalCommercialToRequest(parsed, {
          project_name: projectName || "Room price import",
          include_install: includeInstall,
          include_dallagnese: includeDallagnese,
          price_list_id: priceListId,
        });
        const estimate = buildEstimate(request);
        return NextResponse.json({
          request,
          estimate,
          warnings,
          source: "internal_csv",
          price_list_id: priceListId,
          rooms: parsed.rooms,
        });
      }

      const quotes = [];
      const extractWarnings: string[] = [];

      for (const file of files) {
        const name = file.name.toLowerCase();
        const buf = Buffer.from(await file.arrayBuffer());
        let text: string;
        if (name.endsWith(".txt") || name.endsWith(".csv")) {
          text = buf.toString("utf-8");
        } else if (name.endsWith(".pdf")) {
          text = extractPdfText(buf);
        } else {
          extractWarnings.push(`${file.name}: unsupported type (use PDF or TXT)`);
          continue;
        }

        if (source === "ecad") {
          const ecad = parseEcadOrderText(text);
          quotes.push({
            reference: ecad.reference,
            public_price_eur: ecad.total_eur,
            net_price_eur: null,
            discount_note: null,
            lines: ecad.lines,
            warnings: ecad.warnings,
          });
        } else {
          quotes.push(parseItalyMobilstellaText(text));
        }
      }

      if (quotes.length === 0) {
        return NextResponse.json(
          { error: "No quotes parsed", warnings: extractWarnings },
          { status: 400 },
        );
      }

      const { request, warnings } = italyQuotesToRequest(quotes, {
        project_name: projectName || "Vendor quote import",
        mode,
        use_anne_internal_list: useAnneInternal,
        include_install: includeInstall,
        include_dallagnese: includeDallagnese,
        price_list_id: priceListId,
      });

      const estimate = buildEstimate(request);
      return NextResponse.json({
        request,
        estimate,
        warnings: [...extractWarnings, ...warnings],
        source,
        mode,
        price_list_id: priceListId,
        use_anne_internal_list: useAnneInternal,
        quote_count: quotes.length,
        quotes: quotes.map((q) => ({
          reference: q.reference,
          public_price_eur: q.public_price_eur,
          net_price_eur: q.net_price_eur,
          line_count: q.lines.length,
        })),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Import failed";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  },
  {
    rateLimit: importPostRateLimit.limit,
    windowSec: importPostRateLimit.windowSec,
  },
);
