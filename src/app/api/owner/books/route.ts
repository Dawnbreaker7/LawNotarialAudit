import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedOwnerApi } from "@/lib/owner/auth";
import { fetchOwnerBooksSnapshot } from "@/lib/owner/books";

export const preferredRegion = "sin1";

export async function GET() {
  try {
    const auth = await requireApprovedOwnerApi();
    if (auth.error) return auth.error;

    const snapshot = await fetchOwnerBooksSnapshot();
    return NextResponse.json(snapshot);
  } catch (err) {
    console.error("GET /api/owner/books failed:", err);
    return NextResponse.json(
      { error: "Failed to load notarial books." },
      { status: 500 }
    );
  }
}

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

    const notaryName =
      typeof body.notary_name === "string" ? body.notary_name.trim() : "";
    const jurisdiction =
      typeof body.jurisdiction === "string" ? body.jurisdiction.trim() : "";
    const bookNo = Number(body.book_no);
    const seriesYear = Number(body.series_year);
    const appointmentDate =
      typeof body.appointment_date === "string" &&
      body.appointment_date.trim() !== ""
        ? body.appointment_date.trim()
        : null;
    const commissionExpiry =
      typeof body.commission_expiry === "string" &&
      body.commission_expiry.trim() !== ""
        ? body.commission_expiry.trim()
        : null;
    const isActive = body.is_active === undefined ? true : Boolean(body.is_active);

    if (
      !notaryName ||
      !jurisdiction ||
      !Number.isInteger(bookNo) ||
      bookNo < 1 ||
      !Number.isInteger(seriesYear) ||
      seriesYear < 2000
    ) {
      return NextResponse.json(
        {
          error:
            "Notary name, jurisdiction, valid Book No., and valid Series Year are required.",
        },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: operatingBranches, error: branchErr } = await supabase
      .from("branches")
      .select("id, branch_code, branch_name")
      .in("branch_code", ["GENSAN", "MALUNGON"]);

    const primaryBranch =
      operatingBranches?.find((b) => b.branch_code === "GENSAN") ??
      operatingBranches?.[0] ??
      null;

    if (branchErr || !primaryBranch) {
      return NextResponse.json(
        { error: "Primary branch not found." },
        { status: 404 }
      );
    }

    if (isActive) {
      await supabase
        .from("notarial_books")
        .update({ is_active: false })
        .neq("id", "00000000-0000-0000-0000-000000000000");
    }

    const { data: createdBook, error: insertErr } = await supabase
      .from("notarial_books")
      .insert({
        branch_id: primaryBranch.id,
        notary_name: notaryName,
        jurisdiction,
        appointment_date: appointmentDate,
        commission_expiry: commissionExpiry,
        book_no: bookNo,
        series_year: seriesYear,
        is_active: isActive,
      })
      .select("*")
      .single();

    if (insertErr || !createdBook) {
      throw new Error(insertErr?.message ?? "Failed to create book.");
    }

    await supabase.from("audit_logs").insert({
      branch_id: primaryBranch.id,
      session_id: auth.valid.session.id,
      action: "BOOK_CREATED",
      target_id: createdBook.id,
      old_data: null,
      new_data: {
        branch_code: primaryBranch.branch_code,
        branch_name: "Shared (GenSan & Malungon)",
        ...createdBook,
      },
    });

    return NextResponse.json({ book: createdBook }, { status: 201 });
  } catch (err) {
    console.error("POST /api/owner/books failed:", err);
    return NextResponse.json(
      { error: "Failed to create notarial book." },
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
    if (!body || typeof body.bookId !== "string" || !body.bookId) {
      return NextResponse.json(
        { error: "bookId is required." },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("notarial_books")
      .select("*")
      .eq("id", body.bookId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: "Book not found." }, { status: 404 });
    }

    const notaryName =
      typeof body.notary_name === "string"
        ? body.notary_name.trim()
        : existing.notary_name;
    const jurisdiction =
      typeof body.jurisdiction === "string"
        ? body.jurisdiction.trim()
        : existing.jurisdiction;
    const appointmentDate =
      body.appointment_date === null
        ? null
        : typeof body.appointment_date === "string"
          ? body.appointment_date.trim() || null
          : existing.appointment_date;
    const commissionExpiry =
      body.commission_expiry === null
        ? null
        : typeof body.commission_expiry === "string"
          ? body.commission_expiry.trim() || null
          : existing.commission_expiry;

    const bookNo =
      body.book_no !== undefined ? Number(body.book_no) : existing.book_no;
    const seriesYear =
      body.series_year !== undefined
        ? Number(body.series_year)
        : existing.series_year;
    const isActive =
      typeof body.is_active === "boolean" ? body.is_active : existing.is_active;

    if (
      !notaryName ||
      !jurisdiction ||
      !Number.isInteger(bookNo) ||
      bookNo < 1 ||
      !Number.isInteger(seriesYear) ||
      seriesYear < 2000
    ) {
      return NextResponse.json(
        {
          error:
            "Notary name, jurisdiction, valid Book No., and valid Series Year are required.",
        },
        { status: 400 }
      );
    }

    if (isActive) {
      await supabase
        .from("notarial_books")
        .update({ is_active: false })
        .neq("id", existing.id);
    }

    const { data: updatedBook, error: updateErr } = await supabase
      .from("notarial_books")
      .update({
        notary_name: notaryName,
        jurisdiction,
        appointment_date: appointmentDate,
        commission_expiry: commissionExpiry,
        book_no: bookNo,
        series_year: seriesYear,
        is_active: isActive,
      })
      .eq("id", existing.id)
      .select("*")
      .single();

    if (updateErr || !updatedBook) {
      throw new Error(updateErr?.message ?? "Failed to update book.");
    }

    await supabase.from("audit_logs").insert({
      branch_id: existing.branch_id,
      session_id: auth.valid.session.id,
      action: "BOOK_UPDATED",
      target_id: existing.id,
      old_data: existing,
      new_data: {
        ...updatedBook,
        updated_by: auth.valid.branch.branch_code,
      },
    });

    return NextResponse.json({ book: updatedBook });
  } catch (err) {
    console.error("PATCH /api/owner/books failed:", err);
    return NextResponse.json(
      { error: "Failed to update notarial book." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireApprovedOwnerApi();
    if (auth.error) return auth.error;

    let bookId = request.nextUrl.searchParams.get("id")?.trim() ?? "";
    if (!bookId) {
      const body = (await request.json().catch(() => null)) as {
        bookId?: unknown;
        id?: unknown;
      } | null;
      if (typeof body?.bookId === "string") {
        bookId = body.bookId.trim();
      } else if (typeof body?.id === "string") {
        bookId = body.id.trim();
      }
    }

    if (!bookId) {
      return NextResponse.json(
        { error: "bookId is required." },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("notarial_books")
      .select("*")
      .eq("id", bookId)
      .maybeSingle();

    if (fetchErr) throw new Error(fetchErr.message);
    if (!existing) {
      return NextResponse.json({ error: "Book not found." }, { status: 404 });
    }

    if (existing.is_active) {
      return NextResponse.json(
        {
          error:
            "Cannot delete an active book. Activate another book first before deleting this one.",
        },
        { status: 409 }
      );
    }

    const { count: entryCount, error: countErr } = await supabase
      .from("notarial_entries")
      .select("id", { count: "exact", head: true })
      .eq("book_id", existing.id);

    if (countErr) throw new Error(countErr.message);
    if ((entryCount ?? 0) > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete Book ${existing.book_no}: it already contains ${entryCount} saved entry(ies).`,
        },
        { status: 409 }
      );
    }

    await Promise.all([
      supabase
        .from("entry_number_locks")
        .delete()
        .eq("book_id", existing.id),
      supabase
        .from("book_page_reservations")
        .delete()
        .eq("book_id", existing.id),
      supabase
        .from("book_disabled_ranges")
        .delete()
        .eq("book_id", existing.id),
    ]);

    const { error: deleteErr } = await supabase
      .from("notarial_books")
      .delete()
      .eq("id", existing.id);

    if (deleteErr) throw new Error(deleteErr.message);

    await supabase.from("audit_logs").insert({
      branch_id: existing.branch_id,
      session_id: auth.valid.session.id,
      action: "BOOK_DELETED",
      target_id: existing.id,
      old_data: existing,
      new_data: {
        deleted_by: auth.valid.branch.branch_code,
      },
    });

    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error("DELETE /api/owner/books failed:", err);
    return NextResponse.json(
      { error: "Failed to delete empty notarial book." },
      { status: 500 }
    );
  }
}
