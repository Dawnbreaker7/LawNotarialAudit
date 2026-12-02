"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  BookOpen,
  CheckCircle2,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import OwnerBooksLoading from "@/app/owner/books/loading";
import {
  TAB_CACHE_DEFAULT_TTL_MS,
  TAB_CACHE_KEYS,
  TAB_CACHE_STALE_MS,
  fetchApiJson,
  fetchWithCache,
  getCached,
  invalidateCache,
  isCacheStale,
  setCached,
} from "@/lib/client/tabCache";
import type {
  OwnerBookPageReservation,
  OwnerBookRow,
  OwnerBranchSummary,
} from "@/lib/owner/books";
import type { BookDisabledRange } from "@/types/database";

interface BooksApiPayload {
  branches: OwnerBranchSummary[];
  books: OwnerBookRow[];
}

interface OwnerBooksClientProps {
  initialBranches?: OwnerBranchSummary[];
  initialBooks?: OwnerBookRow[];
}

interface EditBookState {
  book: OwnerBookRow;
  notary_name: string;
  jurisdiction: string;
  appointment_date: string;
  commission_expiry: string;
  book_no: string;
  series_year: string;
  is_active: boolean;
}

interface NewBookFormState {
  notary_name: string;
  jurisdiction: string;
  appointment_date: string;
  commission_expiry: string;
  book_no: string;
  series_year: string;
  is_active: boolean;
}

interface RangeDraftState {
  startEntry: string;
  endEntry: string;
  reason: string;
}

const EMPTY_RANGE_DRAFT: RangeDraftState = {
  startEntry: "",
  endEntry: "",
  reason: "",
};

function formatDate(isoOrDate: string | null): string {
  if (!isoOrDate) return "Not set";
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function OwnerBooksClient({
  initialBranches,
  initialBooks,
}: OwnerBooksClientProps) {
  const [snapshot, setSnapshot] = useState<BooksApiPayload | null>(() => {
    if (initialBranches && initialBooks) {
      return setCached(TAB_CACHE_KEYS.books, {
        branches: initialBranches,
        books: initialBooks,
      });
    }
    return getCached<BooksApiPayload>(TAB_CACHE_KEYS.books);
  });
  const books = snapshot?.books ?? [];
  const [editModal, setEditModal] = useState<EditBookState | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [confirmDeleteBookId, setConfirmDeleteBookId] = useState<string | null>(
    null
  );
  const [newForm, setNewForm] = useState<NewBookFormState>({
    notary_name: "Atty. Venchito M. Bangayan",
    jurisdiction: "General Santos City, Philippines",
    appointment_date: "",
    commission_expiry: "",
    book_no: "",
    series_year: String(new Date().getFullYear()),
    is_active: true,
  });

  const [rangeForms, setRangeForms] = useState<Record<string, RangeDraftState>>(
    {}
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialBranches && initialBooks) return;
    const cached = getCached<BooksApiPayload>(TAB_CACHE_KEYS.books);
    if (cached) {
      setSnapshot(cached);
    }

    if (!cached || isCacheStale(TAB_CACHE_KEYS.books, TAB_CACHE_STALE_MS)) {
      let cancelled = false;
      void fetchWithCache(
        TAB_CACHE_KEYS.books,
        () => fetchApiJson<BooksApiPayload>("/api/owner/books"),
        { force: Boolean(cached), ttlMs: TAB_CACHE_DEFAULT_TTL_MS }
      )
        .then((fresh) => {
          if (!cancelled) {
            setSnapshot(fresh);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled && !cached) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : "Failed to load notarial books."
            );
          }
        });
      return () => {
        cancelled = true;
      };
    }
  }, [initialBranches, initialBooks]);

  async function refreshBooks() {
    const fresh = await fetchWithCache(
      TAB_CACHE_KEYS.books,
      () => fetchApiJson<BooksApiPayload>("/api/owner/books"),
      { force: true, ttlMs: TAB_CACHE_DEFAULT_TTL_MS }
    );
    setSnapshot(fresh);
  }

  function openCreateModal() {
    const maxBookNo = books.reduce((max, b) => Math.max(max, b.book_no), 0);

    setErrorMsg(null);
    setNewForm({
      notary_name: books[0]?.notary_name ?? "Atty. Venchito M. Bangayan",
      jurisdiction:
        books[0]?.jurisdiction ?? "General Santos City, Philippines",
      appointment_date: books[0]?.appointment_date ?? "",
      commission_expiry: books[0]?.commission_expiry ?? "",
      book_no: String(maxBookNo + 1),
      series_year: String(new Date().getFullYear()),
      is_active: true,
    });
    setCreateModalOpen(true);
  }

  async function handleCreateBook(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch("/api/owner/books", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notary_name: newForm.notary_name.trim(),
          jurisdiction: newForm.jurisdiction.trim(),
          appointment_date: newForm.appointment_date || null,
          commission_expiry: newForm.commission_expiry || null,
          book_no: Number(newForm.book_no),
          series_year: Number(newForm.series_year),
          is_active: newForm.is_active,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? "Failed to create book.");
        return;
      }

      setCreateModalOpen(false);
      await refreshBooks();
      invalidateCache(TAB_CACHE_KEYS.dashboard);
      invalidateCache(TAB_CACHE_KEYS.auditPrefix);
      setSuccessMsg(
        `Created shared Book ${newForm.book_no} (Series of ${newForm.series_year}) for GenSan & Malungon.`
      );
    } catch {
      setErrorMsg("Network error while creating book.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editModal) return;

    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch("/api/owner/books", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookId: editModal.book.id,
          notary_name: editModal.notary_name.trim(),
          jurisdiction: editModal.jurisdiction.trim(),
          appointment_date: editModal.appointment_date || null,
          commission_expiry: editModal.commission_expiry || null,
          book_no: Number(editModal.book_no),
          series_year: Number(editModal.series_year),
          is_active: editModal.is_active,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? "Failed to update book.");
        return;
      }

      setEditModal(null);
      await refreshBooks();
      invalidateCache(TAB_CACHE_KEYS.dashboard);
      invalidateCache(TAB_CACHE_KEYS.auditPrefix);
      setSuccessMsg("Updated book and notary details.");
    } catch {
      setErrorMsg("Network error while updating book.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSetActive(book: OwnerBookRow) {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/owner/books", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookId: book.id, is_active: true }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? "Failed to activate book.");
        return;
      }
      await refreshBooks();
      invalidateCache(TAB_CACHE_KEYS.dashboard);
      invalidateCache(TAB_CACHE_KEYS.auditPrefix);
      setSuccessMsg(
        `Book ${book.book_no} (Series of ${book.series_year}) is now the active shared book for GenSan & Malungon.`
      );
    } catch {
      setErrorMsg("Network error while activating book.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteBook(book: OwnerBookRow) {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/owner/books?id=${encodeURIComponent(book.id)}`,
        {
          method: "DELETE",
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        deleted?: boolean;
        error?: string;
      };
      if (!res.ok || !data.deleted) {
        setErrorMsg(data.error ?? "Failed to delete book.");
        return;
      }
      setConfirmDeleteBookId(null);
      await refreshBooks();
      invalidateCache(TAB_CACHE_KEYS.dashboard);
      invalidateCache(TAB_CACHE_KEYS.auditPrefix);
      setSuccessMsg(
        `Deleted empty Book ${book.book_no} (Series of ${book.series_year}).`
      );
    } catch {
      setErrorMsg("Network error while deleting book.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReleaseEmptyPage(
    book: OwnerBookRow,
    reservation: OwnerBookPageReservation
  ) {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/branch/pages/claim", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookId: book.id,
          pageNo: reservation.page_no,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        released?: boolean;
        error?: string;
      };
      if (!res.ok || !data.released) {
        setErrorMsg(data.error ?? "Failed to release empty page.");
        return;
      }
      await refreshBooks();
      setSuccessMsg(
        `Released empty Page ${reservation.page_no} on Book ${book.book_no} (was reserved by ${reservation.branch_name}).`
      );
    } catch {
      setErrorMsg("Network error while releasing reserved page.");
    } finally {
      setBusy(false);
    }
  }

  function getRangeDraft(bookId: string): RangeDraftState {
    return rangeForms[bookId] ?? EMPTY_RANGE_DRAFT;
  }

  function updateRangeDraft(bookId: string, patch: Partial<RangeDraftState>) {
    setRangeForms((prev) => ({
      ...prev,
      [bookId]: {
        ...(prev[bookId] ?? EMPTY_RANGE_DRAFT),
        ...patch,
      },
    }));
  }

  function applyBookRangesUpdate(
    bookId: string,
    updater: (ranges: BookDisabledRange[]) => BookDisabledRange[]
  ) {
    setSnapshot((prev) => {
      if (!prev) return prev;
      const nextBooks = prev.books.map((item) =>
        item.id === bookId
          ? {
              ...item,
              disabled_ranges: updater(item.disabled_ranges ?? []).sort(
                (a, b) => a.start_entry - b.start_entry
              ),
            }
          : item
      );
      return {
        branches: prev.branches,
        books: nextBooks,
      };
    });
    invalidateCache(TAB_CACHE_KEYS.books);
  }

  async function handleAddDisabledRange(book: OwnerBookRow, e: FormEvent) {
    e.preventDefault();
    const draft = getRangeDraft(book.id);
    const startEntry = Number(draft.startEntry);
    const endEntry = Number(draft.endEntry);

    if (
      !Number.isInteger(startEntry) ||
      !Number.isInteger(endEntry) ||
      startEntry < 1 ||
      endEntry > 525 ||
      startEntry > endEntry
    ) {
      setErrorMsg(
        "Entry range must satisfy 1 <= From Entry <= To Entry <= 525."
      );
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/owner/books/ranges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookId: book.id,
          startEntry,
          endEntry,
          reason: draft.reason.trim() || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        range?: BookDisabledRange;
        error?: string;
      };
      if (!res.ok || !data.range) {
        setErrorMsg(data.error ?? "Failed to disable entry range.");
        return;
      }

      const created = data.range;
      applyBookRangesUpdate(book.id, (prev) => [...prev, created]);
      setRangeForms((prev) => ({
        ...prev,
        [book.id]: EMPTY_RANGE_DRAFT,
      }));
      setSuccessMsg(
        `Disabled Entries ${created.start_entry}–${created.end_entry} on Book ${book.book_no} (${book.branch_name}).`
      );
    } catch {
      setErrorMsg("Network error while disabling entry range.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleRange(
    book: OwnerBookRow,
    range: BookDisabledRange
  ) {
    const nextDisabled = !range.is_disabled;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/owner/books/ranges", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rangeId: range.id,
          isDisabled: nextDisabled,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        range?: BookDisabledRange;
        error?: string;
      };
      if (!res.ok || !data.range) {
        setErrorMsg(data.error ?? "Failed to update range status.");
        return;
      }

      const updated = data.range;
      applyBookRangesUpdate(book.id, (prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setSuccessMsg(
        updated.is_disabled
          ? `Disabled Entries ${updated.start_entry}–${updated.end_entry} again on Book ${book.book_no}.`
          : `Enabled Entries ${updated.start_entry}–${updated.end_entry} for backfilling on Book ${book.book_no}.`
      );
    } catch {
      setErrorMsg("Network error while updating entry range.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRange(
    book: OwnerBookRow,
    range: BookDisabledRange
  ) {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/owner/books/ranges?id=${encodeURIComponent(range.id)}`,
        {
          method: "DELETE",
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        deleted?: boolean;
        error?: string;
      };
      if (!res.ok || !data.deleted) {
        setErrorMsg(data.error ?? "Failed to remove entry range.");
        return;
      }

      applyBookRangesUpdate(book.id, (prev) =>
        prev.filter((item) => item.id !== range.id)
      );
      setSuccessMsg(
        `Removed range rule for Entries ${range.start_entry}–${range.end_entry} on Book ${book.book_no}.`
      );
    } catch {
      setErrorMsg("Network error while removing entry range.");
    } finally {
      setBusy(false);
    }
  }

  if (!snapshot) {
    if (errorMsg) {
      return (
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-4 text-sm text-red-900"
        >
          {errorMsg}
        </div>
      );
    }
    return <OwnerBooksLoading />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold text-[#1B2A4A]">
          Notarial Books &amp; Notary Public Management
        </h1>
        <p className="text-sm text-slate-600">
          Configure active Book numbers, Series years, and Notary Public
          metadata for GenSan Branch and Malungon Branch. Branches cannot edit
          these fields.
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-950"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid gap-6">
        <section className="overflow-hidden rounded-xl border border-[#DFD7C8] bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE3D5] bg-[#FAF7F1] px-6 py-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <BookOpen className="h-5 w-5 text-[#9A722C]" />
              <h2 className="font-serif text-lg font-bold text-[#1B2A4A]">
                Unified Notarial Books (Shared: GenSan &amp; Malungon)
              </h2>
              <span className="rounded-full border border-[#B48A3E]/50 bg-[#1B2A4A] px-2.5 py-0.5 text-xs font-semibold text-[#F4DDA8]">
                Shared: GenSan &amp; Malungon
              </span>
            </div>

            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#1B2A4A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#121D36] sm:w-auto"
            >
              <Plus className="h-4 w-4 text-[#DFBE78]" />
              New Shared Book
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {books.length === 0 ? (
              <p className="px-6 py-8 text-sm text-slate-500">
                No notarial books created yet.
              </p>
            ) : (
              books.map((book) => {
                const rangeDraft = getRangeDraft(book.id);
                const disabledRanges = book.disabled_ranges ?? [];
                const pageReservations = book.page_reservations ?? [];
                const gensanReservedPages = pageReservations.filter(
                  (r) => r.branch_code === "GENSAN"
                ).length;
                const malungonReservedPages = pageReservations.filter(
                  (r) => r.branch_code === "MALUNGON"
                ).length;
                const canDeleteBook = !book.is_active && book.entry_count === 0;

                return (
                  <div key={book.id} className="space-y-4 px-6 py-5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-base font-bold tabular-nums text-[#1B2A4A]">
                            Book No. {book.book_no} &bull; Series of{" "}
                            {book.series_year}
                          </span>
                          {book.is_active ? (
                            <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
                              Active Book
                            </span>
                          ) : (
                            <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                              Archived / Inactive
                            </span>
                          )}
                          <span className="rounded-full border border-[#B48A3E]/50 bg-[#1B2A4A] px-2.5 py-0.5 text-xs font-semibold text-[#F4DDA8]">
                            Shared: GenSan &amp; Malungon
                          </span>
                          <span className="rounded-full border border-[#DFD7C8] bg-[#FAF7F1] px-2.5 py-0.5 font-mono text-xs tabular-nums text-slate-700">
                            {book.entry_count} / 525 entries (Pages 2&ndash;106)
                          </span>
                          <span className="rounded-full border border-[#DFD7C8] bg-white px-2.5 py-0.5 font-mono text-xs tabular-nums text-slate-600">
                            GenSan: {book.gensan_entry_count ?? 0} &bull;
                            Malungon: {book.malungon_entry_count ?? 0}
                          </span>
                          {book.entry_count >= 525 && (
                            <span className="rounded-full border border-red-300 bg-[#FEF2F2] px-2.5 py-0.5 text-xs font-semibold text-[#7F1D1D]">
                              Full (525/525)
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 h-2 w-full max-w-xs overflow-hidden rounded-full bg-[#EAE3D5]">
                          <div
                            className={`h-full rounded-full transition-all ${
                              book.entry_count >= 525
                                ? "bg-[#991B1B]"
                                : "bg-[#1B2A4A]"
                            }`}
                            style={{
                              width: `${Math.min(100, Math.round((book.entry_count / 525) * 100))}%`,
                            }}
                          />
                        </div>
                        <div className="text-sm text-slate-700">
                          <strong>Notary Public:</strong> {book.notary_name}{" "}
                          &bull; <strong>Jurisdiction:</strong>{" "}
                          {book.jurisdiction}
                        </div>
                        <div className="font-mono text-xs tabular-nums text-slate-600">
                          Appointment: {formatDate(book.appointment_date)}{" "}
                          &bull; Commission Expiry:{" "}
                          {formatDate(book.commission_expiry)}
                        </div>
                      </div>

                      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                        {!book.is_active && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSetActive(book)}
                            className="min-h-[44px] w-full rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 sm:w-auto"
                          >
                            Set Active
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setEditModal({
                              book,
                              notary_name: book.notary_name,
                              jurisdiction: book.jurisdiction,
                              appointment_date: book.appointment_date ?? "",
                              commission_expiry: book.commission_expiry ?? "",
                              book_no: String(book.book_no),
                              series_year: String(book.series_year),
                              is_active: book.is_active,
                            })
                          }
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1 rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-xs font-semibold text-[#1B2A4A] hover:bg-[#FAF7F1] sm:w-auto"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit Details
                        </button>
                        {canDeleteBook &&
                          (confirmDeleteBookId === book.id ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteBook(book)}
                                className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg bg-red-700 px-3 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteBookId(null)}
                                className="min-h-[44px] rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-[#FAF7F1]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeleteBookId(book.id)}
                              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 sm:w-auto"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete Empty Book
                            </button>
                          ))}
                      </div>
                    </div>

                    {/* Reserved Pages by Branch Summary */}
                    <div className="rounded-xl border border-[#DFD7C8] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-[#1B2A4A]">
                            Reserved Pages by Branch
                          </h3>
                          <p className="text-xs text-slate-600">
                            Each physical 5-entry page is reserved exclusively for
                            one office. Empty claimed pages can be released back
                            to the shared pool.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                          <span className="rounded-full border border-[#1B2A4A]/20 bg-[#1B2A4A]/5 px-2.5 py-0.5 font-semibold text-[#1B2A4A]">
                            GenSan: {gensanReservedPages} pages
                          </span>
                          <span className="rounded-full border border-emerald-300/80 bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-800">
                            Malungon: {malungonReservedPages} pages
                          </span>
                        </div>
                      </div>

                      {pageReservations.length === 0 ? (
                        <p className="mt-2.5 text-xs text-slate-500">
                          No pages claimed yet on Book {book.book_no}.
                        </p>
                      ) : (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {pageReservations.map((resv) => {
                            const startEntry = (resv.page_no - 2) * 5 + 1;
                            const endEntry = Math.min(525, startEntry + 4);
                            const isEmpty = resv.entry_count === 0;
                            const isGensan = resv.branch_code === "GENSAN";

                            return (
                              <div
                                key={resv.id}
                                className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                                  isGensan
                                    ? "border-[#1B2A4A]/20 bg-[#FAF7F1]"
                                    : "border-emerald-300/80 bg-emerald-50/50"
                                }`}
                              >
                                <span className="font-mono font-bold tabular-nums text-[#1B2A4A]">
                                  Page {resv.page_no} (#{startEntry}&ndash;#
                                  {endEntry})
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    isGensan
                                      ? "bg-[#1B2A4A] text-white"
                                      : "bg-emerald-700 text-white"
                                  }`}
                                >
                                  {isGensan ? "GenSan" : "Malungon"}
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                                  {resv.entry_count}/5 saved
                                </span>
                                {isEmpty && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleReleaseEmptyPage(book, resv)
                                    }
                                    className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-amber-300 bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-semibold text-[#78350F] transition hover:bg-amber-100 disabled:opacity-50"
                                  >
                                    <Unlock className="h-3 w-3" />
                                    Release Empty Page
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Book Section & Lapse Range Controls */}
                        <div className="rounded-xl border border-[#DFD7C8] bg-[#FAF7F1]/80 p-4">
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#1B2A4A]">
                                <Lock className="h-4 w-4 text-[#9A722C]" />
                                Book Section &amp; Lapse Range Controls
                              </h3>
                              <p className="text-xs text-slate-600">
                                Temporarily disable lapsed entry ranges while
                                encoders continue ahead, then re-enable when
                                ready for backfilling.
                              </p>
                            </div>
                          </div>

                          <form
                            onSubmit={(e) => void handleAddDisabledRange(book, e)}
                            className="grid gap-2.5 sm:grid-cols-12 sm:items-end"
                          >
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                                From Entry #
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={525}
                                step={1}
                                required
                                placeholder="1"
                                value={rangeDraft.startEntry}
                                onChange={(e) =>
                                  updateRangeDraft(book.id, {
                                    startEntry: e.target.value,
                                  })
                                }
                                className="min-h-[44px] w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 font-mono text-base tabular-nums text-[#1B2A4A] md:text-sm"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                                To Entry #
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={525}
                                step={1}
                                required
                                placeholder="15"
                                value={rangeDraft.endEntry}
                                onChange={(e) =>
                                  updateRangeDraft(book.id, {
                                    endEntry: e.target.value,
                                  })
                                }
                                className="min-h-[44px] w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 font-mono text-base tabular-nums text-[#1B2A4A] md:text-sm"
                              />
                            </div>
                            <div className="sm:col-span-5">
                              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                                Note / Lapse Reason
                              </label>
                              <input
                                type="text"
                                placeholder="Lapsed entries — pending old records"
                                value={rangeDraft.reason}
                                onChange={(e) =>
                                  updateRangeDraft(book.id, {
                                    reason: e.target.value,
                                  })
                                }
                                className="min-h-[44px] w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-base text-[#1B2A4A] md:text-sm"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <button
                                type="submit"
                                disabled={busy}
                                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#1B2A4A] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#121D36] disabled:opacity-50"
                              >
                                <Lock className="h-3.5 w-3.5 text-[#DFBE78]" />
                                Disable Range
                              </button>
                            </div>
                          </form>

                          {disabledRanges.length > 0 && (
                            <div className="mt-3 space-y-2 border-t border-[#EAE3D5] pt-3">
                              {disabledRanges.map((range) => {
                                const startPage =
                                  Math.ceil(range.start_entry / 5) + 1;
                                const endPage =
                                  Math.ceil(range.end_entry / 5) + 1;

                                return (
                                  <div
                                    key={range.id}
                                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#DFD7C8] bg-white px-3.5 py-2.5"
                                  >
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-xs font-bold tabular-nums text-[#1B2A4A]">
                                          Entries {range.start_entry}&ndash;
                                          {range.end_entry}
                                        </span>
                                        <span className="font-mono text-xs tabular-nums text-slate-600">
                                          (Pages {startPage}&ndash;{endPage})
                                        </span>
                                        {range.is_disabled ? (
                                          <span className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-[#FEF2F2] px-2.5 py-0.5 text-xs font-semibold text-[#7F1D1D]">
                                            <Lock className="h-3 w-3" />
                                            Disabled (Locked)
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                                            <Unlock className="h-3 w-3" />
                                            Enabled (Open for Backfill)
                                          </span>
                                        )}
                                      </div>
                                      {range.reason && (
                                        <p className="text-xs text-slate-600">
                                          {range.reason}
                                        </p>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void handleToggleRange(book, range)
                                        }
                                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                                          range.is_disabled
                                            ? "border-emerald-300 bg-[#ECFDF5] text-[#065F46] hover:bg-emerald-100"
                                            : "border-amber-300 bg-[#FFFBEB] text-[#78350F] hover:bg-amber-100"
                                        }`}
                                      >
                                        {range.is_disabled ? (
                                          <>
                                            <Unlock className="h-3.5 w-3.5" />
                                            Enable for Backfill
                                          </>
                                        ) : (
                                          <>
                                            <Lock className="h-3.5 w-3.5" />
                                            Disable Again
                                          </>
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        aria-label={`Remove range ${range.start_entry} to ${range.end_entry}`}
                                        onClick={() =>
                                          void handleDeleteRange(book, range)
                                        }
                                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-red-200 bg-white text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
      </div>

      {/* Create Book Modal */}
      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-[94vw] overflow-y-auto rounded-xl border border-[#DFD7C8] bg-white shadow-xl sm:max-w-lg">
            <div className="flex items-center justify-between border-b border-[#EAE3D5] bg-[#FAF7F1] px-5 py-4 sm:px-6">
              <h3 className="font-serif text-lg font-bold text-[#1B2A4A]">
                New Shared Notarial Book (GenSan &amp; Malungon)
              </h3>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreateBook}
              className="space-y-4 p-5 sm:p-6"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Book No. *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={newForm.book_no}
                    onChange={(e) =>
                      setNewForm({ ...newForm, book_no: e.target.value })
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Series Year *
                  </label>
                  <input
                    type="number"
                    min={2000}
                    required
                    value={newForm.series_year}
                    onChange={(e) =>
                      setNewForm({ ...newForm, series_year: e.target.value })
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Notary Public Name *
                </label>
                <input
                  type="text"
                  required
                  value={newForm.notary_name}
                  onChange={(e) =>
                    setNewForm({ ...newForm, notary_name: e.target.value })
                  }
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Jurisdiction *
                </label>
                <input
                  type="text"
                  required
                  value={newForm.jurisdiction}
                  onChange={(e) =>
                    setNewForm({ ...newForm, jurisdiction: e.target.value })
                  }
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Appointment Date
                  </label>
                  <input
                    type="date"
                    value={newForm.appointment_date}
                    onChange={(e) =>
                      setNewForm({
                        ...newForm,
                        appointment_date: e.target.value,
                      })
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Commission Expiry
                  </label>
                  <input
                    type="date"
                    value={newForm.commission_expiry}
                    onChange={(e) =>
                      setNewForm({
                        ...newForm,
                        commission_expiry: e.target.value,
                      })
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                  />
                </div>
              </div>

              <label className="flex min-h-[44px] items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={newForm.is_active}
                  onChange={(e) =>
                    setNewForm({ ...newForm, is_active: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300"
                />
                Set as the active shared book for GenSan &amp; Malungon immediately
              </label>

              <div className="flex flex-col-reverse gap-2 border-t border-[#EAE3D5] pt-4 sm:flex-row sm:justify-end sm:gap-3">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D8D0C0] px-4 py-2 text-sm font-medium text-[#1B2A4A] hover:bg-[#FAF7F1] sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] w-full rounded-lg bg-[#1B2A4A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#121D36] disabled:opacity-60 sm:w-auto"
                >
                  {busy ? "Creating..." : "Create Book"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Book Modal */}
      {editModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-[94vw] overflow-y-auto rounded-xl border border-[#DFD7C8] bg-white shadow-xl sm:max-w-lg">
            <div className="flex items-center justify-between border-b border-[#EAE3D5] bg-[#FAF7F1] px-5 py-4 sm:px-6">
              <h3 className="font-serif text-lg font-bold text-[#1B2A4A]">
                Edit Shared Book &mdash; Book No. {editModal.book.book_no}
              </h3>
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 p-5 sm:p-6">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Book No. *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editModal.book_no}
                    onChange={(e) =>
                      setEditModal({ ...editModal, book_no: e.target.value })
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Series Year *
                  </label>
                  <input
                    type="number"
                    min={2000}
                    required
                    value={editModal.series_year}
                    onChange={(e) =>
                      setEditModal({
                        ...editModal,
                        series_year: e.target.value,
                      })
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Notary Public Name *
                </label>
                <input
                  type="text"
                  required
                  value={editModal.notary_name}
                  onChange={(e) =>
                    setEditModal({ ...editModal, notary_name: e.target.value })
                  }
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Jurisdiction *
                </label>
                <input
                  type="text"
                  required
                  value={editModal.jurisdiction}
                  onChange={(e) =>
                    setEditModal({ ...editModal, jurisdiction: e.target.value })
                  }
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Appointment Date
                  </label>
                  <input
                    type="date"
                    value={editModal.appointment_date}
                    onChange={(e) =>
                      setEditModal({
                        ...editModal,
                        appointment_date: e.target.value,
                      })
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Commission Expiry
                  </label>
                  <input
                    type="date"
                    value={editModal.commission_expiry}
                    onChange={(e) =>
                      setEditModal({
                        ...editModal,
                        commission_expiry: e.target.value,
                      })
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm"
                  />
                </div>
              </div>

              <label className="flex min-h-[44px] items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={editModal.is_active}
                  onChange={(e) =>
                    setEditModal({ ...editModal, is_active: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300"
                />
                Active shared book (GenSan &amp; Malungon)
              </label>

              <div className="flex flex-col-reverse gap-2 border-t border-[#EAE3D5] pt-4 sm:flex-row sm:justify-end sm:gap-3">
                <button
                  type="button"
                  onClick={() => setEditModal(null)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D8D0C0] px-4 py-2 text-sm font-medium text-[#1B2A4A] hover:bg-[#FAF7F1] sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] w-full rounded-lg bg-[#1B2A4A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#121D36] disabled:opacity-60 sm:w-auto"
                >
                  {busy ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
