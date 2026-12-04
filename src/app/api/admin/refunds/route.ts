import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { paiseToRupeesString } from "@/lib/money/paise";
import { getTermRefundSummary } from "@/services/refund.service";

export const dynamic = "force-dynamic";

function csvCell(val: string | null | undefined): string {
  const safe = (val ?? "").replace(/"/g, '""');
  const guarded = /^[=+\-@]/.test(safe) ? `'${safe}` : safe;
  return `"${guarded}"`;
}

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const termId = req.nextUrl.searchParams.get("termId") ?? undefined;
    const format = req.nextUrl.searchParams.get("format");

    const summary = await getTermRefundSummary(termId);

    if (format === "csv") {
      const header = [
        "MESS ID",
        "USN",
        "Name",
        "Email",
        "Account Status",
        "Refund (INR)",
        "Refund Status",
        "Reference Note",
      ].join(",");
      const lines = summary.rows.map((r) =>
        [
          csvCell(r.messId),
          csvCell(r.usn),
          csvCell(r.name),
          csvCell(r.email),
          csvCell(r.approvalStatus),
          csvCell(paiseToRupeesString(r.amountPaise)),
          csvCell(r.status),
          csvCell(r.referenceNote),
        ].join(",")
      );
      return new NextResponse([header, ...lines].join("\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="refund-list-${summary.term.startDate}.csv"`,
        },
      });
    }

    return NextResponse.json(summary);
  } catch (err) {
    return handleApiError(err);
  }
}
