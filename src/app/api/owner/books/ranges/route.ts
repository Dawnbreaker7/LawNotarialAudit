import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_ENTRY_NUMBER } from "@/lib/branch/register";
import { requireApprovedOwnerApi } from "@/lib/owner/auth";

export const preferredRegion = "sin1";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireApprovedOwnerApi();
    if (auth.error) return auth.error;

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 }
      );
    }

    const bookId = typeof body.bookId === "string" ? body.bookId.trim() : "";
    const startEntry = Number(body.startEntry);
    const endEntry = Number(body.endEntry);
    const reason =
      typeof body.reason === "string" && body.reason.trim() !== ""
        ? body.reason.trim()
        : null;

    if (!bookId) {
      return NextResponse.json(
        { error: "Book ID is required." },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(startEntry) ||
      !Number.isInteger(endEntry) ||
      startEntry < 1 ||
      endEntry > MAX_ENTRY_NUMBER ||
      startEntry > endEntry
    ) {
      return NextResponse.json(
        {
          error:
            "Entry range must satisfy 1 <= From Entry <= To Entry <= 525.",
        },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: book, error: bookErr } = await supabase
      .from("notarial_books")
      .select("id, branch_id, book_no, series_year")
      .eq("id", bookId)
      .maybeSingle();

    if (bookErr) throw new Error(bookErr.message);
    if (!book) {
      return NextResponse.json({ error: "Book not found." }, { status: 404 });
    }

    const { data: createdRange, error: insertErr } = await supabase
      .from("book_disabled_ranges")
      .insert({
        book_id: book.id,
        start_entry: startEntry,
        end_entry: endEntry,
        reason,
        is_disabled: true,
      })
      .select("*")
      .single();

    if (insertErr || !createdRange) {
      throw new Error(
        insertErr?.message ?? "Failed to create disabled book range."
      );
    }

    await supabase.from("audit_logs").insert({
      branch_id: book.branch_id,
      session_id: auth.valid.session.id,
      action: "BOOK_RANGE_DISABLED",
      target_id: createdRange.id,
      old_data: null,
      new_data: {
        book_id: book.id,
        book_no: book.book_no,
        series_year: book.series_year,
        start_entry: createdRange.start_entry,
        end_entry: createdRange.end_entry,
        reason: createdRange.reason,
        is_disabled: createdRange.is_disabled,
      },
    });

    return NextResponse.json({ range: createdRange }, { status: 201 });
  } catch (err) {
    console.error("POST /api/owner/books/ranges failed:", err);
    return NextResponse.json(
      { error: "Failed to disable entry range." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireApprovedOwnerApi();
    if (auth.error) return auth.error;

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 }
      );
    }

    const rangeId = typeof body.rangeId === "string" ? body.rangeId.trim() : "";
    if (!rangeId || typeof body.isDisabled !== "boolean") {
      return NextResponse.json(
        { error: "rangeId and boolean isDisabled are required." },
        { status: 400 }
      );
    }

    const isDisabled = body.isDisabled;
    const supabase = createAdminClient();

    const { data: existing, error: fetchErr } = await supabase
      .from("book_disabled_ranges")
      .select("*")
      .eq("id", rangeId)
      .maybeSingle();

    if (fetchErr) throw new Error(fetchErr.message);
    if (!existing) {
      return NextResponse.json(
        { error: "Book range rule not found." },
        { status: 404 }
      );
    }

    const { data: book } = await supabase
      .from("notarial_books")
      .select("branch_id, book_no, series_year")
      .eq("id", existing.book_id)
      .maybeSingle();

    const { data: updatedRange, error: updateErr } = await supabase
      .from("book_disabled_ranges")
      .update({
        is_disabled: isDisabled,
        updated_at: new Date().toISOString(),
      })
      .eq("id", rangeId)
      .select("*")
      .single();

    if (updateErr || !updatedRange) {
      throw new Error(
        updateErr?.message ?? "Failed to update book range status."
      );
    }

    await supabase.from("audit_logs").insert({
      branch_id: book?.branch_id ?? null,
      session_id: auth.valid.session.id,
      action: isDisabled ? "BOOK_RANGE_DISABLED" : "BOOK_RANGE_ENABLED",
      target_id: updatedRange.id,
      old_data: {
        is_disabled: existing.is_disabled,
      },
      new_data: {
        book_id: updatedRange.book_id,
        book_no: book?.book_no ?? null,
        series_year: book?.series_year ?? null,
        start_entry: updatedRange.start_entry,
        end_entry: updatedRange.end_entry,
        reason: updatedRange.reason,
        is_disabled: updatedRange.is_disabled,
      },
    });

    return NextResponse.json({ range: updatedRange });
  } catch (err) {
    console.error("PATCH /api/owner/books/ranges failed:", err);
    return NextResponse.json(
      { error: "Failed to update entry range." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireApprovedOwnerApi();
    if (auth.error) return auth.error;

    let rangeId = request.nextUrl.searchParams.get("id")?.trim() ?? "";
    if (!rangeId) {
      const body = (await request.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (body && typeof body.rangeId === "string") {
        rangeId = body.rangeId.trim();
      } else if (body && typeof body.id === "string") {
        rangeId = body.id.trim();
      }
    }

    if (!rangeId) {
      return NextResponse.json(
        { error: "rangeId is required." },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("book_disabled_ranges")
      .select("*")
      .eq("id", rangeId)
      .maybeSingle();

    if (fetchErr) throw new Error(fetchErr.message);
    if (!existing) {
      return NextResponse.json(
        { error: "Book range rule not found." },
        { status: 404 }
      );
    }

    const { data: book } = await supabase
      .from("notarial_books")
      .select("branch_id, book_no, series_year")
      .eq("id", existing.book_id)
      .maybeSingle();

    const { error: deleteErr } = await supabase
      .from("book_disabled_ranges")
      .delete()
      .eq("id", rangeId);

    if (deleteErr) {
      throw new Error(deleteErr.message);
    }

    await supabase.from("audit_logs").insert({
      branch_id: book?.branch_id ?? null,
      session_id: auth.valid.session.id,
      action: "BOOK_RANGE_DELETED",
      target_id: existing.id,
      old_data: {
        book_id: existing.book_id,
        book_no: book?.book_no ?? null,
        series_year: book?.series_year ?? null,
        start_entry: existing.start_entry,
        end_entry: existing.end_entry,
        reason: existing.reason,
        is_disabled: existing.is_disabled,
      },
      new_data: null,
    });

    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error("DELETE /api/owner/books/ranges failed:", err);
    return NextResponse.json(
      { error: "Failed to remove entry range." },
      { status: 500 }
    );
  }
}
