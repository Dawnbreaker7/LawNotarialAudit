import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  canAccessBranchPortal,
  getBranchDisplayName,
  getValidSession,
} from "@/lib/auth/session";
import {
  fetchBookPageReservations,
  formatBranchLockHolderName,
  getPageEntryRange,
  getSharedActiveBook,
  MAX_PAGE_NO,
  MIN_PAGE_NO,
} from "@/lib/branch/register";

export const preferredRegion = "sin1";

function parsePageNo(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num < MIN_PAGE_NO || num > MAX_PAGE_NO) {
    return null;
  }
  return num;
}

export async function POST(request: NextRequest) {
  try {
    const valid = await getValidSession({ touchLastSeen: false });
    if (!valid) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!canAccessBranchPortal(valid)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = (await request.json().catch(() => null)) as {
      bookId?: unknown;
      pageNo?: unknown;
    } | null;

    const bookId = typeof body?.bookId === "string" ? body.bookId.trim() : "";
    const pageNo = parsePageNo(body?.pageNo);

    if (!bookId || pageNo === null) {
      return NextResponse.json(
        { error: "Valid bookId and pageNo (2–106) are required." },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const sharedBook = await getSharedActiveBook(supabase);
    if (!sharedBook || sharedBook.id !== bookId) {
      return NextResponse.json(
        { error: "Shared active notarial book not found." },
        { status: 404 }
      );
    }

    const userName = formatBranchLockHolderName(valid);
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "claim_book_page",
      {
        p_book_id: sharedBook.id,
        p_page_no: pageNo,
        p_branch_id: valid.branch.id,
        p_user_id: valid.branch_user_id ?? null,
        p_user_name: userName,
      }
    );

    if (rpcError) {
      throw new Error(rpcError.message);
    }

    const result = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    const pageReservations = await fetchBookPageReservations(
      sharedBook.id,
      valid.branch.id,
      supabase
    );

    if (!result?.claimed) {
      const ownerBranchName =
        typeof result?.owner_branch_name === "string" &&
        result.owner_branch_name
          ? result.owner_branch_name
          : "the other branch";
      return NextResponse.json(
        {
          error:
            (typeof result?.message === "string" && result.message) ||
            `Page ${pageNo} is already reserved by ${ownerBranchName}.`,
          reason: result?.reason ?? "reserved_by_other_branch",
          owner_branch_name: ownerBranchName,
          pageReservations,
        },
        { status: 409 }
      );
    }

    await supabase.from("audit_logs").insert({
      branch_id: valid.branch.id,
      session_id: valid.session.id,
      action: "BOOK_PAGE_CLAIMED",
      target_id: sharedBook.id,
      old_data: null,
      new_data: {
        book_id: sharedBook.id,
        book_no: sharedBook.book_no,
        series_year: sharedBook.series_year,
        page_no: pageNo,
        branch_code: valid.branch.branch_code,
        branch_name: getBranchDisplayName(valid.branch),
        claimed_by_name: userName,
      },
    });

    return NextResponse.json({
      claimed: true,
      pageNo,
      pageReservations,
    });
  } catch (err) {
    console.error("POST /api/branch/pages/claim failed:", err);
    return NextResponse.json(
      { error: "Failed to reserve register page." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const valid = await getValidSession({ touchLastSeen: false });
    if (!valid) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const isOwner = valid.role === "owner";
    if (!isOwner && !canAccessBranchPortal(valid)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    let bookId = request.nextUrl.searchParams.get("bookId")?.trim() ?? "";
    let rawPageNo: unknown = request.nextUrl.searchParams.get("pageNo");

    if (!bookId || rawPageNo === null) {
      const body = (await request.json().catch(() => null)) as {
        bookId?: unknown;
        pageNo?: unknown;
      } | null;
      if (!bookId && typeof body?.bookId === "string") {
        bookId = body.bookId.trim();
      }
      if (rawPageNo === null && body?.pageNo !== undefined) {
        rawPageNo = body.pageNo;
      }
    }

    const pageNo = parsePageNo(rawPageNo);
    if (!bookId || pageNo === null) {
      return NextResponse.json(
        { error: "Valid bookId and pageNo (2–106) are required." },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: existing, error: lookupError } = await supabase
      .from("book_page_reservations")
      .select("id, book_id, page_no, branch_id, claimed_by_name, claimed_at")
      .eq("book_id", bookId)
      .eq("page_no", pageNo)
      .maybeSingle();

    if (lookupError) {
      throw new Error(lookupError.message);
    }
    if (!existing) {
      return NextResponse.json(
        { error: `Page ${pageNo} reservation not found.` },
        { status: 404 }
      );
    }

    if (!isOwner && existing.branch_id !== valid.branch.id) {
      return NextResponse.json(
        { error: "You can only release pages reserved by your branch." },
        { status: 403 }
      );
    }

    const { startEntry, endEntry } = getPageEntryRange(pageNo);
    const { count: savedCount, error: countError } = await supabase
      .from("notarial_entries")
      .select("id", { count: "exact", head: true })
      .eq("book_id", bookId)
      .gte("entry_number", startEntry)
      .lte("entry_number", endEntry);

    if (countError) {
      throw new Error(countError.message);
    }
    if ((savedCount ?? 0) > 0) {
      return NextResponse.json(
        {
          error: `Cannot release Page ${pageNo}: ${savedCount} entry(ies) have already been saved for Entries ${startEntry}–${endEntry}.`,
        },
        { status: 409 }
      );
    }

    const { error: lockDeleteError } = await supabase
      .from("entry_number_locks")
      .delete()
      .eq("book_id", bookId)
      .gte("entry_number", startEntry)
      .lte("entry_number", endEntry);

    if (lockDeleteError) {
      console.warn(
        "Non-fatal warning clearing locks on released page:",
        lockDeleteError.message
      );
    }

    const { error: deleteError } = await supabase
      .from("book_page_reservations")
      .delete()
      .eq("id", existing.id);

    if (deleteError) {
      throw new Error(deleteError.message);
    }

    await supabase.from("audit_logs").insert({
      branch_id: existing.branch_id,
      session_id: valid.session.id,
      action: "BOOK_PAGE_RELEASED",
      target_id: bookId,
      old_data: existing,
      new_data: {
        book_id: bookId,
        page_no: pageNo,
        released_by: valid.staff_name || getBranchDisplayName(valid.branch),
      },
    });

    const pageReservations = await fetchBookPageReservations(
      bookId,
      valid.branch.id,
      supabase
    );

    return NextResponse.json({
      released: true,
      pageNo,
      pageReservations,
    });
  } catch (err) {
    console.error("DELETE /api/branch/pages/claim failed:", err);
    return NextResponse.json(
      { error: "Failed to release register page." },
      { status: 500 }
    );
  }
}
