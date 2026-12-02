import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  canAccessBranchPortal,
  getValidSession,
} from "@/lib/auth/session";
import {
  fetchActiveEntryLocksForBook,
  fetchDisabledRangesForBook,
  findDisabledRangeForEntry,
  formatBranchLockHolderName,
  formatDisabledRangeErrorMessage,
  getSharedActiveBook,
  MAX_ENTRY_NUMBER,
} from "@/lib/branch/register";

export const preferredRegion = "sin1";

const DEFAULT_LOCK_TTL_SECONDS = 120;

interface LockRequestBody {
  action?: unknown;
  bookId?: unknown;
  entryNumber?: unknown;
  lockToken?: unknown;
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

    const rawText = await request.text().catch(() => "");
    let body: LockRequestBody | null = null;
    if (rawText) {
      try {
        body = JSON.parse(rawText) as LockRequestBody;
      } catch {
        body = null;
      }
    }

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid lock request payload." },
        { status: 400 }
      );
    }

    const action = body.action === "release" ? "release" : "acquire";
    const bookId = typeof body.bookId === "string" ? body.bookId.trim() : "";
    const entryNumber = Number(body.entryNumber);
    const lockToken =
      typeof body.lockToken === "string" && body.lockToken.trim() !== ""
        ? body.lockToken.trim()
        : valid.session.id;

    if (!bookId) {
      return NextResponse.json(
        { error: "Active bookId is required." },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(entryNumber) ||
      entryNumber < 1 ||
      entryNumber > MAX_ENTRY_NUMBER
    ) {
      return NextResponse.json(
        { error: "Entry No. must be between 1 and 525." },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const userId = valid.branch_user_id ?? null;
    const userName = formatBranchLockHolderName(valid);

    if (action === "release") {
      const { data: bookRow, error: bookError } = await supabase
        .from("notarial_books")
        .select("id")
        .eq("id", bookId)
        .maybeSingle();

      if (bookError) {
        throw new Error(bookError.message);
      }
      if (!bookRow) {
        return NextResponse.json(
          { error: "Notarial book not found." },
          { status: 404 }
        );
      }

      const { error: releaseError } = await supabase.rpc("release_entry_lock", {
        p_book_id: bookRow.id,
        p_entry_number: entryNumber,
        p_user_id: userId,
        p_session_token: lockToken,
      });

      if (releaseError) {
        throw new Error(releaseError.message);
      }

      return NextResponse.json({ released: true });
    }

    // Verify bookId matches the shared active book across branches.
    const sharedBook = await getSharedActiveBook(supabase);
    if (!sharedBook || sharedBook.id !== bookId) {
      return NextResponse.json(
        { error: "Shared active notarial book not found." },
        { status: 404 }
      );
    }
    const bookRow = sharedBook;

    const lockContext = {
      currentLockToken: lockToken,
      branchUserId: userId,
    };

    const [disabledRanges, existingEntryRes] = await Promise.all([
      fetchDisabledRangesForBook(bookRow.id, supabase),
      supabase
        .from("notarial_entries")
        .select("id")
        .eq("book_id", bookRow.id)
        .eq("entry_number", entryNumber)
        .maybeSingle(),
    ]);

    if (existingEntryRes.error) {
      throw new Error(existingEntryRes.error.message);
    }

    if (existingEntryRes.data) {
      const lockedEntries = await fetchActiveEntryLocksForBook(
        bookRow.id,
        lockContext,
        supabase
      );
      return NextResponse.json(
        {
          acquired: false,
          reason: "already_saved",
          message: `Entry #${entryNumber} is already saved in Book ${sharedBook.book_no}.`,
          lockedEntries,
          disabledRanges,
        },
        { status: 409 }
      );
    }

    const disabledMatch = findDisabledRangeForEntry(
      entryNumber,
      disabledRanges
    );
    if (disabledMatch) {
      const lockedEntries = await fetchActiveEntryLocksForBook(
        bookRow.id,
        lockContext,
        supabase
      );
      return NextResponse.json(
        {
          acquired: false,
          reason: "disabled_by_owner",
          error: formatDisabledRangeErrorMessage(entryNumber, disabledMatch),
          disabled_range: disabledMatch,
          disabledRanges,
          lockedEntries,
        },
        { status: 423 }
      );
    }

    const { data: rpcResult, error: acquireError } = await supabase.rpc(
      "acquire_entry_lock",
      {
        p_book_id: bookRow.id,
        p_branch_id: valid.branch.id,
        p_entry_number: entryNumber,
        p_user_id: userId,
        p_user_name: userName,
        p_session_token: lockToken,
        p_ttl_seconds: DEFAULT_LOCK_TTL_SECONDS,
      }
    );

    if (acquireError) {
      throw new Error(acquireError.message);
    }

    const result = Array.isArray(rpcResult) ? rpcResult[0] : rpcResult;
    const acquired = Boolean(result?.acquired);
    const lockedByName =
      typeof result?.locked_by_name === "string" && result.locked_by_name
        ? result.locked_by_name
        : "another user";
    const expiresAt =
      typeof result?.expires_at === "string"
        ? result.expires_at
        : new Date(Date.now() + DEFAULT_LOCK_TTL_SECONDS * 1000).toISOString();

    const lockedEntries = await fetchActiveEntryLocksForBook(
      bookRow.id,
      lockContext,
      supabase
    );

    if (!acquired) {
      return NextResponse.json(
        {
          acquired: false,
          reason: result?.reason ?? "locked_by_other",
          locked_by_name: lockedByName,
          expires_at: expiresAt,
          message: `Entry #${entryNumber} is currently being used by ${lockedByName}.`,
          lockedEntries,
          disabledRanges,
        },
        { status: 423 }
      );
    }

    return NextResponse.json({
      acquired: true,
      locked_by_name: lockedByName,
      expires_at: expiresAt,
      lockedEntries,
      disabledRanges,
    });
  } catch (err) {
    console.error("POST /api/branch/entries/lock failed:", err);
    return NextResponse.json(
      { error: "Failed to process entry number lock." },
      { status: 500 }
    );
  }
}

