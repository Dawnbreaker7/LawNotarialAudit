import { NextRequest, NextResponse } from "next/server";
import { requireOwnerOrBranchManagerApi } from "@/lib/owner/auth";
import { queryOwnerLogs } from "@/lib/owner/audit";

export const preferredRegion = "sin1";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOwnerOrBranchManagerApi();
    if (auth.error) return auth.error;

    const sp = request.nextUrl.searchParams;
    const limitParam = sp.get("limit");
    const parsedLimit = limitParam ? Number(limitParam) : 100;
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(Math.max(Math.trunc(parsedLimit), 1), 100)
      : 100;

    const scopedBranchId =
      auth.valid.role === "branch_manager" ? auth.valid.branch.id : undefined;

    const logs = await queryOwnerLogs({
      limit,
      target_id: sp.get("target_id") ?? undefined,
      action: sp.get("action") ?? undefined,
      branch_code: scopedBranchId
        ? undefined
        : (sp.get("branch_code") ?? undefined),
      scopedBranchId,
      date_from: sp.get("date_from") ?? undefined,
      date_to: sp.get("date_to") ?? undefined,
    });

    return NextResponse.json({ logs });
  } catch (err) {
    console.error("GET /api/owner/logs failed:", err);
    return NextResponse.json(
      { error: "Failed to load audit logs." },
      { status: 500 }
    );
  }
}
