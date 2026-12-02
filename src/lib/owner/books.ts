import { createAdminClient } from "@/lib/supabase/admin";
import { getBranchDisplayName } from "@/lib/auth/session";
import type {
  BookDisabledRange,
  NotarialBook,
  OperatingBranchCode,
} from "@/types/database";

export interface OwnerBookRow extends NotarialBook {
  branch_code: OperatingBranchCode;
  branch_name: string;
  entry_count: number;
  gensan_entry_count: number;
  malungon_entry_count: number;
  is_shared: boolean;
  disabled_ranges: BookDisabledRange[];
}

export interface OwnerBranchSummary {
  id: string;
  branch_code: OperatingBranchCode;
  branch_name: string;
}

export async function fetchOwnerBooksSnapshot(): Promise<{
  branches: OwnerBranchSummary[];
  books: OwnerBookRow[];
}> {
  const supabase = createAdminClient();

  const [branchesRes, booksRes, entriesRes, rangesRes] = await Promise.all([
    supabase
      .from("branches")
      .select("id, branch_code, branch_name")
      .in("branch_code", ["GENSAN", "MALUNGON"]),
    supabase
      .from("notarial_books")
      .select(
        "id, branch_id, notary_name, jurisdiction, appointment_date, commission_expiry, book_no, series_year, is_active"
      )
      .order("is_active", { ascending: false })
      .order("series_year", { ascending: false })
      .order("book_no", { ascending: false }),
    supabase.from("notarial_entries").select("book_id, branch_id"),
    supabase
      .from("book_disabled_ranges")
      .select(
        "id, book_id, start_entry, end_entry, reason, is_disabled, created_at, updated_at"
      )
      .order("start_entry", { ascending: true }),
  ]);

  if (branchesRes.error) throw new Error(branchesRes.error.message);
  if (booksRes.error) throw new Error(booksRes.error.message);
  if (entriesRes.error) throw new Error(entriesRes.error.message);
  if (rangesRes.error) {
    console.warn(
      "Non-fatal warning loading book_disabled_ranges:",
      rangesRes.error.message
    );
  }

  const branches: OwnerBranchSummary[] = (branchesRes.data ?? [])
    .filter(
      (b): b is { id: string; branch_code: OperatingBranchCode; branch_name: string } =>
        b.branch_code === "GENSAN" || b.branch_code === "MALUNGON"
    )
    .map((b) => ({
      id: b.id,
      branch_code: b.branch_code,
      branch_name: getBranchDisplayName(b),
    }))
    .sort((a, b) => a.branch_code.localeCompare(b.branch_code));

  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const gensanBranchId =
    branches.find((b) => b.branch_code === "GENSAN")?.id ?? null;
  const malungonBranchId =
    branches.find((b) => b.branch_code === "MALUNGON")?.id ?? null;

  const entryCounts = new Map<string, number>();
  const gensanCounts = new Map<string, number>();
  const malungonCounts = new Map<string, number>();
  for (const e of entriesRes.data ?? []) {
    entryCounts.set(e.book_id, (entryCounts.get(e.book_id) ?? 0) + 1);
    if (gensanBranchId && e.branch_id === gensanBranchId) {
      gensanCounts.set(e.book_id, (gensanCounts.get(e.book_id) ?? 0) + 1);
    } else if (malungonBranchId && e.branch_id === malungonBranchId) {
      malungonCounts.set(e.book_id, (malungonCounts.get(e.book_id) ?? 0) + 1);
    }
  }

  const rangesByBook = new Map<string, BookDisabledRange[]>();
  const rangeRows = rangesRes.error ? [] : (rangesRes.data ?? []);
  for (const rng of rangeRows) {
    const existing = rangesByBook.get(rng.book_id) ?? [];
    existing.push(rng as BookDisabledRange);
    rangesByBook.set(rng.book_id, existing);
  }

  const books: OwnerBookRow[] = [];
  for (const bk of booksRes.data ?? []) {
    const branch = branchMap.get(bk.branch_id);
    if (!branch) continue;
    const gensanEntryCount = gensanCounts.get(bk.id) ?? 0;
    const malungonEntryCount = malungonCounts.get(bk.id) ?? 0;
    books.push({
      ...bk,
      branch_code: branch.branch_code,
      branch_name: branch.branch_name,
      entry_count: entryCounts.get(bk.id) ?? 0,
      gensan_entry_count: gensanEntryCount,
      malungon_entry_count: malungonEntryCount,
      is_shared: true,
      disabled_ranges: rangesByBook.get(bk.id) ?? [],
    });
  }

  return { branches, books };
}
