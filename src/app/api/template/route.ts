import { readFileSync } from "fs";
import { join } from "path";
import { NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";

export const runtime = "nodejs";

export const GET = withSecureApi(
  async () => {
    const csv = readFileSync(
      join(process.cwd(), "public", "muretti-estimate-template.csv"),
      "utf-8",
    );

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="muretti-estimate-template.csv"',
      },
    });
  },
  { requireCsrf: false },
);
