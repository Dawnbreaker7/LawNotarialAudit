import { NextRequest, NextResponse } from "next/server";
import { requireOwnerOrBranchManagerApi } from "@/lib/owner/auth";
import { queryOwnerAuditData } from "@/lib/owner/audit";

export const preferredRegion = "sin1";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOwnerOrBranchManagerApi();
    if (auth.error) return auth.error;

    const sp = request.nextUrl.searchParams;
    const rawPageSize = sp.get("page_size")?.trim().toLowerCase();
    const pageSize: number | "all" | undefined =
      rawPageSize === "all"
        ? "all"
        : rawPageSize && Number.isFinite(Number(rawPageSize))
          ? Number(rawPageSize)
          : undefined;
    const rawPage = sp.get("page")?.trim();
    const page =
      rawPage && Number.isFinite(Number(rawPage)) ? Number(rawPage) : undefined;

    const isBranchManager = auth.valid.role === "branch_manager";

    const data = await queryOwnerAuditData({
      branch_code: isBranchManager
        ? auth.valid.branch.branch_code
        : (sp.get("branch_code") ?? undefined),
      scopedBranchId: isBranchManager ? auth.valid.branch.id : undefined,
      book_id: sp.get("book_id") ?? undefined,
      date_from: sp.get("date_from") ?? undefined,
      date_to: sp.get("date_to") ?? undefined,
      search: sp.get("search") ?? undefined,
      review_status: sp.get("status") ?? sp.get("review_status") ?? undefined,
      payment_type: sp.get("payment_type") ?? undefined,
      page,
      page_size: pageSize,
    });

    return NextResponse.json(data);
  } catch (err) {
    console.error("GET /api/owner/audit failed:", err);
    return NextResponse.json(
      { error: "Failed to load master audit data." },
      { status: 500 }
    );
  }
}
