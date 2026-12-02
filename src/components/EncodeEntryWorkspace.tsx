"use client";

import { useMemo, useState, type DragEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  FileCheck2,
  FileText,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  BookPageReservationSummary,
  BranchRegisterSnapshot,
} from "@/lib/branch/register";
import { buildAuditAttachmentTarget } from "@/lib/storage/naming";
import type { NotarialEntry, PaymentType } from "@/types/database";

export const ENTRIES_PER_PAGE = 5;
export const MIN_PAGE_NO = 2;
export const MAX_PAGE_NO = 106;
export const MAX_ENTRY_NUMBER = 525;

export const NOTARIAL_ACT_TYPES = [
  "Acknowledgment",
  "Jurat",
  "Oath / Affirmation",
  "Copy Certification",
  "Signature Witnessing",
] as const;

const COMMON_INSTRUMENT_TITLES = [
  "Affidavit of Loss",
  "Deed of Absolute Sale",
  "Special Power of Attorney",
  "Sworn Statement",
  "Contract of Lease",
] as const;

export interface EntryFormState {
  entry_number: string;
  page_no: string;
  instrument_title: string;
  parties: string;
  secondary_parties: string;
  competent_evidence_id: string;
  notarized_at: string;
  notarial_act_type: string;
  amount_paid: string;
  payment_type: PaymentType;
  acknowledgement_receipt: string;
  place_and_remarks: string;
}

export type EntryLockState =
  | { status: "idle" }
  | { status: "acquiring"; entryNumber: number }
  | {
      status: "acquired";
      entryNumber: number;
      lockedByName: string;
      expiresAt: string;
    }
  | {
      status: "locked_by_other";
      entryNumber: number;
      lockedByName: string;
      expiresAt?: string;
    };

export interface PendingAttachmentFile {
  id: string;
  file: File;
  fileLabel: string;
  previewUrl: string | null;
}

export function getPageForEntry(entryNumber: number): number {
  return Math.min(
    MAX_PAGE_NO,
    Math.max(MIN_PAGE_NO, Math.ceil(entryNumber / ENTRIES_PER_PAGE) + 1)
  );
}

const PHP_FORMATTER = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
});

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-PH", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatPhpAmount(amount: number): string {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return PHP_FORMATTER.format(safe);
}

export function formatEntryDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return DATE_TIME_FORMATTER.format(parsed);
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PaymentTypePill({ paymentType }: { paymentType: PaymentType }) {
  if (paymentType === "partial") {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-300 bg-[#FFFBEB] px-2 py-0.5 text-xs font-semibold text-[#78350F]">
        Partial Payment
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-emerald-300 bg-[#ECFDF5] px-2 py-0.5 text-xs font-semibold text-[#065F46]">
      Full Amount
    </span>
  );
}

interface EncodeEntryWorkspaceProps {
  snapshot: BranchRegisterSnapshot;
  branchDisplay: string;
  oppositeBranchName: string;
  form: EntryFormState;
  setForm: React.Dispatch<React.SetStateAction<EntryFormState>>;
  entryOptions: number[];
  usedEntryNumbersCount: number;
  usedEntrySet: Set<number>;
  lockedByOtherMap: Map<number, string>;
  disabledEntryReasonMap: Map<number, string>;
  reservationByPageMap: Map<number, BookPageReservationSummary>;
  lockState: EntryLockState;
  parsedEntryNumber: number;
  previewPageNo: number;
  selectedPhysicalPageNo: number | null;
  selectedPageReservation: BookPageReservationSummary | null;
  isPageReservedByOther: boolean;
  isPageUnclaimed: boolean;
  canReleaseCurrentPage: boolean;
  releasingPage: boolean;
  isCustomEntryMode: boolean;
  setIsCustomEntryMode: React.Dispatch<React.SetStateAction<boolean>>;
  isOutOfBoundsEntry: boolean;
  isOutOfBoundsPage: boolean;
  isDuplicateSelected: boolean;
  isDisabledByOwnerSelected: boolean;
  disabledByOwnerReason: string | null;
  isLockedByOtherSelected: boolean;
  lockedByOtherName: string;
  nextUnlockedEntryNumber: number | null;
  hasValidAmountPaid: boolean;
  formError: string | null;
  selectedFiles: PendingAttachmentFile[];
  filePickerError: string | null;
  pageEntriesByNumber: Map<number, NotarialEntry>;
  onEntryNumberSelected: (entryNo: number) => void;
  onRequestConfirmPage: (pageNo: number, targetEntryNumber?: number) => void;
  onReleaseEmptyPage: (pageNo: number) => void;
  onSelectFiles: (files: FileList | null) => void;
  onRemoveSelectedFile: (fileId: string) => void;
  onUpdateSelectedFileLabel: (fileId: string, label: string) => void;
  onSwitchToNextAvailableEntry: () => void;
  onSetNotarizedNow: () => void;
  onResetDraftFields: () => void;
  onReviewSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export default function EncodeEntryWorkspace({
  snapshot,
  branchDisplay,
  oppositeBranchName,
  form,
  setForm,
  entryOptions,
  usedEntryNumbersCount,
  usedEntrySet,
  lockedByOtherMap,
  disabledEntryReasonMap,
  reservationByPageMap,
  lockState,
  parsedEntryNumber,
  previewPageNo,
  selectedPhysicalPageNo,
  selectedPageReservation,
  isPageReservedByOther,
  isPageUnclaimed,
  canReleaseCurrentPage,
  releasingPage,
  isCustomEntryMode,
  setIsCustomEntryMode,
  isOutOfBoundsEntry,
  isOutOfBoundsPage,
  isDuplicateSelected,
  isDisabledByOwnerSelected,
  disabledByOwnerReason,
  isLockedByOtherSelected,
  lockedByOtherName,
  nextUnlockedEntryNumber,
  hasValidAmountPaid,
  formError,
  selectedFiles,
  filePickerError,
  pageEntriesByNumber,
  onEntryNumberSelected,
  onRequestConfirmPage,
  onReleaseEmptyPage,
  onSelectFiles,
  onRemoveSelectedFile,
  onUpdateSelectedFileLabel,
  onSwitchToNextAvailableEntry,
  onSetNotarizedNow,
  onResetDraftFields,
  onReviewSubmit,
}: EncodeEntryWorkspaceProps) {
  const [dragActive, setDragActive] = useState(false);

  const slotStart = Math.max(1, (previewPageNo - MIN_PAGE_NO) * ENTRIES_PER_PAGE + 1);
  const slotNumbers = useMemo(
    () =>
      Array.from({ length: ENTRIES_PER_PAGE }, (_, idx) => slotStart + idx).filter(
        (num) => num <= MAX_ENTRY_NUMBER
      ),
    [slotStart]
  );

  const bookUsagePercent = Math.min(
    100,
    Math.round((usedEntryNumbersCount / MAX_ENTRY_NUMBER) * 100)
  );

  const isSubmitDisabled =
    !snapshot.book ||
    snapshot.isBookFull ||
    isDuplicateSelected ||
    isDisabledByOwnerSelected ||
    isPageReservedByOther ||
    isPageUnclaimed ||
    isLockedByOtherSelected ||
    isOutOfBoundsEntry ||
    isOutOfBoundsPage ||
    !hasValidAmountPaid;

  function handleSelectEntryNumber(entryNo: number) {
    onEntryNumberSelected(entryNo);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    if (!snapshot.book || snapshot.isBookFull) return;
    onSelectFiles(event.dataTransfer.files);
  }

  const parsedPaidPreview = Number(form.amount_paid);
  const displayPaidPreview =
    form.amount_paid.trim() !== "" && Number.isFinite(parsedPaidPreview)
      ? formatPhpAmount(parsedPaidPreview)
      : "₱0.00";

  return (
    <div className="space-y-5">
      {snapshot.book && snapshot.isBookFull && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-[#FEF2F2] px-4 py-3.5 text-sm font-medium text-[#7F1D1D]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
          <span>
            Book {snapshot.bookDisplayNo} (Series {snapshot.book.series_year})
            has reached the maximum 525 entries (Pages 2&ndash;106) for{" "}
            {branchDisplay}. Please notify the Owner to open a new Notarial
            Book.
          </span>
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-300 bg-[#FEF2F2] px-4 py-3 text-sm text-[#7F1D1D]"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" />
          <span>{formError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Strict Sequential 1 -> 10 Grouped Form */}
        <form
          onSubmit={onReviewSubmit}
          className="space-y-5 lg:col-span-8"
        >
          <fieldset
            disabled={!snapshot.book || snapshot.isBookFull}
            className="divide-y divide-[#EAE3D5] overflow-hidden rounded-xl border border-[#DFD7C8] bg-white shadow-xs disabled:opacity-65"
          >
            {/* SECTION I: Registry Entry & Instrument (1–2) */}
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-[#B48A3E]" />
                  <h2 className="font-serif text-lg font-bold text-[#1B2A4A]">
                    Registry Slot &amp; Instrument
                  </h2>
                </div>
                <span className="font-mono text-xs font-medium tabular-nums text-[#64748B]">
                  Judicial Form No. 143 &bull; Columns 1&ndash;2
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                {/* 1. Entry No. */}
                <div className="sm:col-span-2">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="entry_number"
                      className="block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                    >
                      1. Entry No. *
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCustomEntryMode((prev) => !prev)}
                      className="text-xs font-semibold text-[#1B2A4A] underline underline-offset-2 hover:text-[#121D36]"
                    >
                      {isCustomEntryMode ? "Use Dropdown" : "Custom #"}
                    </button>
                  </div>

                  {isCustomEntryMode ? (
                    <input
                      id="entry_number"
                      type="number"
                      min={1}
                      max={MAX_ENTRY_NUMBER}
                      step={1}
                      required
                      value={form.entry_number}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = Number(raw);
                        if (
                          Number.isInteger(num) &&
                          num >= 1 &&
                          num <= MAX_ENTRY_NUMBER
                        ) {
                          onEntryNumberSelected(num);
                        } else {
                          setForm((prev) => ({
                            ...prev,
                            entry_number: raw,
                          }));
                        }
                      }}
                      className={`min-h-[44px] w-full rounded-lg border px-3 py-2 font-mono text-base font-semibold tabular-nums text-[#1C2434] focus:outline-none md:text-sm ${
                        isDuplicateSelected ||
                        isOutOfBoundsEntry ||
                        isPageReservedByOther ||
                        isLockedByOtherSelected
                          ? "border-red-500 bg-[#FEF2F2]"
                          : isDisabledByOwnerSelected || isPageUnclaimed
                            ? "border-amber-500 bg-[#FFFBEB]"
                            : "border-[#DFD7C8] bg-white focus:border-[#1B2A4A]"
                      }`}
                    />
                  ) : (
                    <select
                      id="entry_number"
                      required
                      value={form.entry_number}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = Number(raw);
                        if (
                          Number.isInteger(num) &&
                          num >= 1 &&
                          num <= MAX_ENTRY_NUMBER
                        ) {
                          onEntryNumberSelected(num);
                        } else {
                          setForm((prev) => ({
                            ...prev,
                            entry_number: raw,
                          }));
                        }
                      }}
                      className={`min-h-[44px] w-full rounded-lg border px-3 py-2 font-mono text-base font-semibold tabular-nums text-[#1C2434] focus:outline-none md:text-sm ${
                        isPageReservedByOther || isLockedByOtherSelected
                          ? "border-red-500 bg-[#FEF2F2]"
                          : isDisabledByOwnerSelected || isPageUnclaimed
                            ? "border-amber-500 bg-[#FFFBEB]"
                            : "border-[#DFD7C8] bg-white focus:border-[#1B2A4A]"
                      }`}
                    >
                      {snapshot.isBookFull ? (
                        <option value="">Book Full (525 / 525)</option>
                      ) : (
                        entryOptions.map((num) => {
                          const entryPageNo = getPageForEntry(num);
                          const pageResv = reservationByPageMap.get(entryPageNo);
                          const isReservedOther = Boolean(
                            pageResv && !pageResv.is_own_branch
                          );
                          const isUsed = usedEntrySet.has(num);
                          const isDisabledByOwner =
                            !isUsed && disabledEntryReasonMap.has(num);
                          const holderName = lockedByOtherMap.get(num);
                          const isLockedOther = Boolean(holderName);
                          return (
                            <option
                              key={num}
                              value={String(num)}
                              disabled={
                                isUsed ||
                                isDisabledByOwner ||
                                isReservedOther ||
                                isLockedOther
                              }
                            >
                              {isUsed
                                ? `Entry #${num} (Page ${entryPageNo}) — Used (Locked)`
                                : isDisabledByOwner
                                  ? `Entry #${num} (Page ${entryPageNo}) — Disabled by Owner`
                                  : isReservedOther
                                    ? `Entry #${num} (Page ${entryPageNo}) — Reserved for ${pageResv?.branch_name ?? oppositeBranchName}`
                                    : isLockedOther
                                      ? `Entry #${num} (Page ${entryPageNo}) — In use by ${holderName}`
                                      : pageResv?.is_own_branch
                                        ? `Entry #${num} (Page ${entryPageNo} • Your Branch)`
                                        : `Entry #${num} (Page ${entryPageNo} • Unclaimed — Confirm to Use)`}
                            </option>
                          );
                        })
                      )}
                    </select>
                  )}

                  {isOutOfBoundsEntry ? (
                    <p
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[#7F1D1D]"
                    >
                      Entry No. cannot exceed 525 per book.
                    </p>
                  ) : isDuplicateSelected ? (
                    <p
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[#7F1D1D]"
                    >
                      Entry No. #{parsedEntryNumber} is already used in Book{" "}
                      {snapshot.bookDisplayNo} and cannot be selected.
                    </p>
                  ) : isDisabledByOwnerSelected ? (
                    <p
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[#78350F]"
                    >
                      Disabled by Owner
                      {disabledByOwnerReason ? `: ${disabledByOwnerReason}` : "."}
                    </p>
                  ) : isPageReservedByOther ? (
                    <p
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[#7F1D1D]"
                    >
                      Page {selectedPhysicalPageNo} is reserved exclusively for{" "}
                      {selectedPageReservation?.branch_name ?? oppositeBranchName}.
                    </p>
                  ) : isPageUnclaimed && selectedPhysicalPageNo !== null ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-[#FFFBEB] px-2.5 py-0.5 text-xs font-semibold text-[#78350F]">
                        Page {selectedPhysicalPageNo} &bull; Unclaimed — Confirm to Use
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onRequestConfirmPage(
                            selectedPhysicalPageNo,
                            parsedEntryNumber
                          )
                        }
                        className="text-xs font-semibold text-[#1B2A4A] underline underline-offset-2 hover:text-[#121D36]"
                      >
                        Confirm &amp; Reserve Page {selectedPhysicalPageNo}
                      </button>
                    </div>
                  ) : isLockedByOtherSelected ? (
                    <p
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[#7F1D1D]"
                    >
                      In use by {lockedByOtherName}.
                    </p>
                  ) : lockState.status === "acquired" &&
                    lockState.entryNumber === parsedEntryNumber ? (
                    <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      Reserved for your account &bull; Entry #{parsedEntryNumber}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs text-[#64748B]">
                      Sequential 1&ndash;525 across Pages 2&ndash;106
                    </p>
                  )}
                </div>

                {/* Page No. */}
                <div>
                  <label
                    htmlFor="page_no"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                  >
                    Page No. (2&ndash;106) *
                  </label>
                  <input
                    id="page_no"
                    type="number"
                    min={MIN_PAGE_NO}
                    max={MAX_PAGE_NO}
                    step={1}
                    required
                    value={form.page_no}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        page_no: e.target.value,
                      }))
                    }
                    className={`min-h-[44px] w-full rounded-lg border px-3 py-2 font-mono text-base font-semibold tabular-nums text-[#1C2434] focus:outline-none md:text-sm ${
                      isOutOfBoundsPage
                        ? "border-red-500 bg-[#FEF2F2]"
                        : "border-[#DFD7C8] bg-white focus:border-[#1B2A4A]"
                    }`}
                  />
                  {isOutOfBoundsPage ? (
                    <p
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[#7F1D1D]"
                    >
                      Page No. must be between 2 and 106.
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs text-[#64748B]">
                      Auto-mapped (5 per page)
                    </p>
                  )}
                </div>
              </div>

              {/* 2. Title / Description of Instrument */}
              <div>
                <label
                  htmlFor="instrument_title"
                  className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                >
                  2. Title / Description of Instrument *
                </label>
                <input
                  id="instrument_title"
                  type="text"
                  required
                  placeholder="e.g. Deed of Absolute Sale / Affidavit of Loss"
                  value={form.instrument_title}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      instrument_title: e.target.value,
                    }))
                  }
                  className="min-h-[44px] w-full rounded-lg border border-[#DFD7C8] bg-white px-3 py-2 text-base text-[#1C2434] placeholder:text-[#64748B] focus:border-[#1B2A4A] focus:outline-none md:text-sm"
                />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-[#64748B]">Quick fill:</span>
                  {COMMON_INSTRUMENT_TITLES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          instrument_title: preset,
                        }))
                      }
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                        form.instrument_title === preset
                          ? "border-[#1B2A4A] bg-[#1B2A4A] text-white"
                          : "border-[#DFD7C8] bg-[#FAF7F1] text-[#1B2A4A] hover:bg-[#F4EFE4]"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* SECTION II: Parties, Identity, Date & Act Type (3–7) */}
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-bold text-[#1B2A4A]">
                  Parties, Identity &amp; Notarial Act
                </h2>
                <span className="font-mono text-xs font-medium tabular-nums text-[#64748B]">
                  Columns 3&ndash;7
                </span>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <label
                    htmlFor="parties"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                  >
                    3. Names &amp; Addresses of Parties *
                  </label>
                  <textarea
                    id="parties"
                    rows={3}
                    required
                    placeholder="e.g. Juan Dela Cruz — Brgy. Lagao, General Santos City"
                    value={form.parties}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, parties: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#DFD7C8] bg-white px-3 py-2 text-base text-[#1C2434] placeholder:text-[#64748B] focus:border-[#1B2A4A] focus:outline-none md:text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="secondary_parties"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                  >
                    4. Names &amp; Addresses of Parties (Optional)
                  </label>
                  <textarea
                    id="secondary_parties"
                    rows={3}
                    placeholder="Additional parties for next register column (leave blank if none)"
                    value={form.secondary_parties}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        secondary_parties: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-[#DFD7C8] bg-white px-3 py-2 text-base text-[#1C2434] placeholder:text-[#64748B] focus:border-[#1B2A4A] focus:outline-none md:text-sm"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-12">
                <div className="sm:col-span-7">
                  <label
                    htmlFor="competent_evidence_id"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                  >
                    5. Competent Evidence of Identity
                  </label>
                  <input
                    id="competent_evidence_id"
                    type="text"
                    placeholder="e.g. PhilSys ID No. 1234-5678-9012 / Driver's License"
                    value={form.competent_evidence_id}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        competent_evidence_id: e.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-lg border border-[#DFD7C8] bg-white px-3 py-2 text-base text-[#1C2434] placeholder:text-[#64748B] focus:border-[#1B2A4A] focus:outline-none md:text-sm"
                  />
                </div>

                <div className="sm:col-span-5">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="notarized_at"
                      className="block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                    >
                      6. Date &amp; Time *
                    </label>
                    <button
                      type="button"
                      onClick={onSetNotarizedNow}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B2A4A] underline underline-offset-2 hover:text-[#121D36]"
                    >
                      <CalendarClock className="h-3.5 w-3.5 text-[#B48A3E]" />
                      Set Now
                    </button>
                  </div>
                  <input
                    id="notarized_at"
                    type="datetime-local"
                    required
                    value={form.notarized_at}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        notarized_at: e.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-lg border border-[#DFD7C8] bg-white px-3 py-2 font-mono text-base tabular-nums text-[#1C2434] focus:border-[#1B2A4A] focus:outline-none md:text-sm"
                  />
                </div>
              </div>

              {/* 7. Type of Notarial Act */}
              <div>
                <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  7. Type of Notarial Act *
                </span>
                <div
                  role="radiogroup"
                  aria-label="Type of Notarial Act"
                  className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
                >
                  {NOTARIAL_ACT_TYPES.map((actType) => {
                    const selected = form.notarial_act_type === actType;
                    return (
                      <button
                        key={actType}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            notarial_act_type: actType,
                          }))
                        }
                        className={`min-h-[44px] rounded-lg border px-3 py-2 text-center text-xs font-semibold transition ${
                          selected
                            ? "border-[#1B2A4A] bg-[#1B2A4A] text-white shadow-2xs"
                            : "border-[#DFD7C8] bg-[#FAF7F1] text-[#1B2A4A] hover:bg-[#F4EFE4]"
                        }`}
                      >
                        {actType}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* SECTION III: Payment Collection, Receipt & Remarks (8–9) */}
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-bold text-[#1B2A4A]">
                  Payment Collection, Receipt &amp; Remarks
                </h2>
                <span className="font-mono text-xs font-medium tabular-nums text-[#64748B]">
                  Columns 8&ndash;9
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="amount_paid"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                  >
                    8a. Amount Paid (₱) *
                  </label>
                  <div className="flex min-h-[44px] overflow-hidden rounded-lg border border-[#DFD7C8] bg-white focus-within:border-[#1B2A4A]">
                    <span className="flex items-center border-r border-[#EAE3D5] bg-[#FAF7F1] px-3 font-mono text-sm font-semibold text-[#1B2A4A]">
                      ₱
                    </span>
                    <input
                      id="amount_paid"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      placeholder="0.00"
                      value={form.amount_paid}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          amount_paid: e.target.value,
                        }))
                      }
                      className="min-h-[44px] w-full bg-white px-3 py-2 font-mono text-base font-semibold tabular-nums text-[#1C2434] placeholder:font-sans placeholder:text-[#64748B] focus:outline-none md:text-sm"
                    />
                  </div>
                </div>

                <div>
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    8b. Payment Type *
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Payment Type"
                    className="grid min-h-[44px] grid-cols-2 gap-1.5 rounded-lg border border-[#DFD7C8] bg-[#FAF7F1] p-1"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={form.payment_type === "full"}
                      onClick={() =>
                        setForm((prev) => ({ ...prev, payment_type: "full" }))
                      }
                      className={`rounded-md px-2 py-1.5 text-xs font-semibold transition ${
                        form.payment_type === "full"
                          ? "bg-[#1B2A4A] text-white shadow-2xs"
                          : "text-[#1C2434] hover:bg-white"
                      }`}
                    >
                      Full Amount
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={form.payment_type === "partial"}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          payment_type: "partial",
                        }))
                      }
                      className={`rounded-md px-2 py-1.5 text-xs font-semibold transition ${
                        form.payment_type === "partial"
                          ? "bg-amber-700 text-white shadow-2xs"
                          : "text-[#1C2434] hover:bg-white"
                      }`}
                    >
                      Partial Payment
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="acknowledgement_receipt"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                  >
                    8c. Acknowledgement Receipt
                  </label>
                  <input
                    id="acknowledgement_receipt"
                    type="text"
                    placeholder="e.g. AR-2026-001"
                    value={form.acknowledgement_receipt}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        acknowledgement_receipt: e.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-lg border border-[#DFD7C8] bg-white px-3 py-2 font-mono text-base tabular-nums text-[#1C2434] placeholder:font-sans placeholder:text-[#64748B] focus:border-[#1B2A4A] focus:outline-none md:text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="place_and_remarks"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                  >
                    9. Place / Remarks (Optional)
                  </label>
                  <input
                    id="place_and_remarks"
                    type="text"
                    placeholder="Other than Notary's office / remarks"
                    value={form.place_and_remarks}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        place_and_remarks: e.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-lg border border-[#DFD7C8] bg-white px-3 py-2 text-base text-[#1C2434] placeholder:text-[#64748B] focus:border-[#1B2A4A] focus:outline-none md:text-sm"
                  />
                </div>
              </div>
            </div>

            {/* SECTION IV: Supporting Scans & IDs (10) */}
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-bold text-[#1B2A4A]">
                  Supporting Scans &amp; IDs
                </h2>
                <span className="font-mono text-xs font-medium tabular-nums text-[#64748B]">
                  Column 10 &bull; Optional
                </span>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={`space-y-3 rounded-xl border border-dashed p-4 transition ${
                  dragActive
                    ? "border-[#1B2A4A] bg-[#FBF5E8]"
                    : "border-[#DFD7C8] bg-[#FAF7F1]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <label
                      htmlFor="entry_attachments"
                      className="block text-xs font-semibold uppercase tracking-wide text-[#1B2A4A]"
                    >
                      10. Attach Scanned Instrument or IDs
                    </label>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      Drag and drop files here or browse &bull; JPG, PNG, WebP,
                      or PDF (max 10 MB each).
                    </p>
                  </div>
                  <label
                    htmlFor="entry_attachments"
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-[#DFD7C8] bg-white px-3.5 py-2 text-xs font-semibold text-[#1B2A4A] shadow-2xs transition hover:bg-[#F4EFE4]"
                  >
                    <Upload className="h-4 w-4 text-[#B48A3E]" />
                    Attach Files
                    <input
                      id="entry_attachments"
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) => {
                        onSelectFiles(e.target.files);
                        e.target.value = "";
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                {filePickerError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-[#FEF2F2] px-3 py-2 text-xs text-[#7F1D1D]"
                  >
                    {filePickerError}
                  </div>
                )}

                {selectedFiles.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {selectedFiles.map((item) => {
                      const previewTarget = buildAuditAttachmentTarget({
                        branchCode: snapshot.branch.branch_code,
                        bookNo: snapshot.book?.book_no ?? 0,
                        entryNumber:
                          Number.isInteger(parsedEntryNumber) &&
                          parsedEntryNumber >= 1
                            ? parsedEntryNumber
                            : snapshot.nextAvailableEntryNumber ?? 1,
                        personName: form.parties,
                        documentTitle: form.instrument_title,
                        fileLabel: item.fileLabel,
                        originalFilename: item.file.name,
                        mimeType: item.file.type,
                      });
                      const labelInputId = `file-label-${item.id}`;
                      return (
                        <div
                          key={item.id}
                          className="space-y-2.5 rounded-lg border border-[#DFD7C8] bg-white p-3"
                        >
                          <div className="flex items-center gap-3">
                            {item.previewUrl ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={item.previewUrl}
                                alt={item.file.name}
                                className="h-12 w-12 shrink-0 rounded border border-[#DFD7C8] object-cover"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-red-200 bg-[#FEF2F2] text-[#7F1D1D]">
                                <FileText className="h-5 w-5" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-[#1C2434]">
                                {item.file.name}
                              </p>
                              <p className="font-mono text-xs tabular-nums text-[#64748B]">
                                {formatAttachmentSize(item.file.size)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRemoveSelectedFile(item.id)}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B] transition hover:bg-[#FEF2F2] hover:text-[#7F1D1D]"
                              aria-label={`Remove ${item.file.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          <div>
                            <label
                              htmlFor={labelInputId}
                              className="mb-1 block text-xs font-semibold text-[#1B2A4A]"
                            >
                              File Name / Label
                            </label>
                            <input
                              id={labelInputId}
                              type="text"
                              maxLength={60}
                              value={item.fileLabel}
                              onChange={(e) =>
                                onUpdateSelectedFileLabel(
                                  item.id,
                                  e.target.value
                                )
                              }
                              placeholder="e.g. Valid-ID or Deed-of-Sale"
                              className="min-h-[44px] w-full rounded-lg border border-[#D8D0C0] bg-[#FAF7F1]/60 px-3 py-2 text-base text-[#1C2434] placeholder:text-[#64748B] focus:border-[#1B2A4A] focus:bg-white focus:outline-none md:text-sm"
                            />
                            <p
                              title={previewTarget.standardizedFilename}
                              className="mt-1 truncate font-mono text-xs tabular-nums text-[#64748B]"
                            >
                              Audit name: {previewTarget.standardizedFilename}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </fieldset>

          {/* Sticky Bottom Review & Action Bar */}
          <div className="sticky bottom-3 z-20 space-y-3 rounded-xl border border-[#DFD7C8] bg-white/95 p-4 shadow-md backdrop-blur">
            {isDisabledByOwnerSelected && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-[#FFFBEB] p-3.5 text-sm text-[#78350F] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div className="space-y-0.5">
                    <p className="font-medium">
                      Entry #{parsedEntryNumber} is temporarily disabled by the
                      Owner. Switch to the next open entry or ask the Owner to
                      enable this range for backfilling.
                    </p>
                    {disabledByOwnerReason && (
                      <p className="text-xs text-amber-800">
                        Reason: {disabledByOwnerReason}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSwitchToNextAvailableEntry}
                  disabled={nextUnlockedEntryNumber === null}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-[#1B2A4A] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#121D36] disabled:opacity-50"
                >
                  Switch to Next Available Entry
                  {nextUnlockedEntryNumber !== null
                    ? ` (#${nextUnlockedEntryNumber})`
                    : ""}
                </button>
              </div>
            )}

            {isPageReservedByOther && selectedPhysicalPageNo !== null && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-red-300 bg-[#FEF2F2] p-3.5 text-sm text-[#7F1D1D] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <span className="font-medium">
                    Page {selectedPhysicalPageNo} is reserved exclusively for{" "}
                    <strong>
                      {selectedPageReservation?.branch_name ??
                        oppositeBranchName}
                    </strong>
                    . Each 5-entry page belongs to a single office.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onSwitchToNextAvailableEntry}
                  disabled={nextUnlockedEntryNumber === null}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-[#1B2A4A] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#121D36] disabled:opacity-50"
                >
                  Switch to Next Available Entry
                  {nextUnlockedEntryNumber !== null
                    ? ` (#${nextUnlockedEntryNumber})`
                    : ""}
                </button>
              </div>
            )}

            {isPageUnclaimed && selectedPhysicalPageNo !== null && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-[#FFFBEB] p-3.5 text-sm text-[#78350F] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span className="font-medium">
                    Page {selectedPhysicalPageNo} is currently unclaimed. Confirm
                    that {oppositeBranchName} will not use Page{" "}
                    {selectedPhysicalPageNo} before saving.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onRequestConfirmPage(
                      selectedPhysicalPageNo,
                      Number.isInteger(parsedEntryNumber)
                        ? parsedEntryNumber
                        : undefined
                    )
                  }
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-[#1B2A4A] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#121D36]"
                >
                  Confirm &amp; Reserve Page {selectedPhysicalPageNo}
                </button>
              </div>
            )}

            {isLockedByOtherSelected && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-red-300 bg-[#FEF2F2] p-3.5 text-sm text-[#7F1D1D] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <span className="font-medium">
                    Entry #{parsedEntryNumber} is currently being used by{" "}
                    <strong>{lockedByOtherName}</strong>. You cannot proceed
                    while this entry is in use.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onSwitchToNextAvailableEntry}
                  disabled={nextUnlockedEntryNumber === null}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-[#1B2A4A] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#121D36] disabled:opacity-50"
                >
                  Switch to Next Available Entry
                  {nextUnlockedEntryNumber !== null
                    ? ` (#${nextUnlockedEntryNumber})`
                    : ""}
                </button>
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-[#64748B]">
                <span className="rounded-md border border-[#DFD7C8] bg-[#FAF7F1] px-2 py-1 font-semibold text-[#1B2A4A]">
                  Book {snapshot.bookDisplayNo} &bull; Page {previewPageNo} &bull;
                  Entry #{form.entry_number || "—"}
                </span>
                <span className="font-semibold text-[#065F46]">
                  {displayPaidPreview}
                </span>
                <span>
                  &bull; {selectedFiles.length}{" "}
                  {selectedFiles.length === 1 ? "scan" : "scans"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={!snapshot.book || snapshot.isBookFull}
                  onClick={onResetDraftFields}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#DFD7C8] bg-white px-3.5 py-2 text-xs font-semibold text-[#1B2A4A] transition hover:bg-[#FAF7F1] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#64748B]" />
                  Reset Fields
                </button>
                <button
                  type="submit"
                  disabled={isSubmitDisabled}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#1B2A4A] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#121D36] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-initial"
                >
                  <FileCheck2 className="h-4 w-4 text-[#B48A3E]" />
                  Review &amp; Confirm Entry
                </button>
              </div>
            </div>
          </div>
        </form>

        {/* RIGHT RAIL: Sticky Live Page Slots & Register Preview */}
        <aside
          aria-label="Live register page tracker and draft preview"
          className="space-y-5 lg:sticky lg:top-20 lg:col-span-4"
        >
          {/* Target Page 5-Slot Tracker */}
          <div className="rounded-xl border border-[#DFD7C8] bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE3D5] pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-serif text-base font-bold text-[#1B2A4A]">
                  Page {previewPageNo} Slots
                </h3>
                {(() => {
                  const previewResv = reservationByPageMap.get(previewPageNo);
                  if (previewResv?.is_own_branch) {
                    return (
                      <span className="rounded-full border border-emerald-300 bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#065F46]">
                        Page {previewPageNo} &bull; Your Branch
                      </span>
                    );
                  }
                  if (previewResv && !previewResv.is_own_branch) {
                    return (
                      <span className="rounded-full border border-red-300 bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-[#7F1D1D]">
                        Reserved for {previewResv.branch_name}
                      </span>
                    );
                  }
                  return (
                    <span className="rounded-full border border-amber-300 bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-semibold text-[#78350F]">
                      Page {previewPageNo} &bull; Unclaimed
                    </span>
                  );
                })()}
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#64748B]">
                #{slotStart}&ndash;#{Math.min(MAX_ENTRY_NUMBER, slotStart + 4)}
              </span>
            </div>

            {canReleaseCurrentPage &&
              selectedPhysicalPageNo === previewPageNo && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#EAE3D5] bg-[#FAF7F1] px-3 py-2">
                  <span className="text-xs text-[#64748B]">
                    Page {previewPageNo} has 0 saved entries.
                  </span>
                  <button
                    type="button"
                    disabled={releasingPage}
                    onClick={() => onReleaseEmptyPage(previewPageNo)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-amber-300 bg-[#FFFBEB] px-2.5 py-1 text-xs font-semibold text-[#78350F] transition hover:bg-amber-100 disabled:opacity-50"
                  >
                    {releasingPage
                      ? "Releasing..."
                      : `Release Empty Page ${previewPageNo}`}
                  </button>
                </div>
              )}

            <div className="mt-3 space-y-2">
              {slotNumbers.map((slotNo) => {
                const slotResv = reservationByPageMap.get(previewPageNo);
                const isSlotReservedOther = Boolean(
                  slotResv && !slotResv.is_own_branch
                );
                const isUsed = usedEntrySet.has(slotNo);
                const disabledReason = disabledEntryReasonMap.get(slotNo);
                const holderName = lockedByOtherMap.get(slotNo);
                const isSelected = parsedEntryNumber === slotNo;
                const existing = pageEntriesByNumber.get(slotNo);

                if (isUsed) {
                  return (
                    <div
                      key={slotNo}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#EAE3D5] bg-[#FAF7F1] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold tabular-nums text-[#1B2A4A]">
                          Entry #{slotNo}
                        </div>
                        {existing?.instrument_title && (
                          <div className="truncate text-[#64748B]">
                            {existing.instrument_title}
                          </div>
                        )}
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-300 bg-[#F1F5F9] px-2 py-0.5 font-semibold text-[#1E293B]">
                        <Lock className="h-3 w-3" />
                        Saved
                      </span>
                    </div>
                  );
                }

                if (disabledReason) {
                  return (
                    <div
                      key={slotNo}
                      className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-[#FFFBEB] px-3 py-2 text-xs text-[#78350F]"
                    >
                      <span className="font-mono font-bold tabular-nums">
                        Entry #{slotNo}
                      </span>
                      <span className="inline-flex items-center gap-1 truncate font-semibold">
                        <Lock className="h-3 w-3 shrink-0" />
                        Disabled by Owner
                      </span>
                    </div>
                  );
                }

                if (holderName) {
                  return (
                    <div
                      key={slotNo}
                      className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-[#FEF2F2] px-3 py-2 text-xs text-[#7F1D1D]"
                    >
                      <span className="font-mono font-bold tabular-nums">
                        Entry #{slotNo}
                      </span>
                      <span className="truncate font-semibold">
                        In use by {holderName}
                      </span>
                    </div>
                  );
                }

                if (isSlotReservedOther) {
                  return (
                    <div
                      key={slotNo}
                      className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-[#FEF2F2] px-3 py-2 text-xs text-[#7F1D1D]"
                    >
                      <span className="font-mono font-bold tabular-nums">
                        Entry #{slotNo}
                      </span>
                      <span className="inline-flex items-center gap-1 truncate font-semibold">
                        <Lock className="h-3 w-3 shrink-0" />
                        Reserved ({slotResv?.branch_name ?? oppositeBranchName})
                      </span>
                    </div>
                  );
                }

                if (isSelected) {
                  return (
                    <div
                      key={slotNo}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#1B2A4A] bg-[#1B2A4A] px-3 py-2 text-xs text-white"
                    >
                      <span className="font-mono font-bold tabular-nums">
                        Entry #{slotNo}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 font-semibold text-[#F4DDA8]">
                        <CheckCircle2 className="h-3 w-3" />
                        {lockState.status === "acquired" &&
                        lockState.entryNumber === slotNo
                          ? "Reserved (You)"
                          : "Drafting Now"}
                      </span>
                    </div>
                  );
                }

                return (
                  <button
                    key={slotNo}
                    type="button"
                    disabled={!snapshot.book || snapshot.isBookFull}
                    onClick={() => handleSelectEntryNumber(slotNo)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-[#DFD7C8] bg-white px-3 py-2 text-left text-xs transition hover:border-[#1B2A4A] hover:bg-[#FAF7F1] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="font-mono font-bold tabular-nums text-[#1B2A4A]">
                      Entry #{slotNo}
                    </span>
                    <span className="font-semibold text-[#065F46]">
                      Available &rarr;
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Book Progress Meter */}
            <div className="mt-4 border-t border-[#EAE3D5] pt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#64748B]">
                  Book {snapshot.bookDisplayNo} Capacity
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#1B2A4A]">
                  {usedEntryNumbersCount} / {MAX_ENTRY_NUMBER}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#EAE3D5]">
                <div
                  className={`h-full rounded-full transition-all ${
                    usedEntryNumbersCount >= MAX_ENTRY_NUMBER
                      ? "bg-[#991B1B]"
                      : "bg-[#1B2A4A]"
                  }`}
                  style={{ width: `${bookUsagePercent}%` }}
                />
              </div>
              <p className="mt-1 font-mono text-xs tabular-nums text-[#64748B]">
                Pages 2&ndash;106 ({bookUsagePercent}% filled)
              </p>
            </div>
          </div>

          {/* Live Ledger Draft Preview */}
          <div className="rounded-xl border border-[#DFD7C8] bg-[#FAF7F1] p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 border-b border-[#DFD7C8] pb-3">
              <h3 className="font-serif text-base font-bold text-[#1B2A4A]">
                Live Entry Preview
              </h3>
              <span className="rounded-full border border-[#DFD7C8] bg-white px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#1B2A4A]">
                #{form.entry_number || "—"} &bull; P.{previewPageNo}
              </span>
            </div>

            <dl className="mt-3 space-y-2.5 text-xs">
              <div>
                <dt className="font-semibold uppercase tracking-wide text-[#64748B]">
                  Instrument &amp; Act
                </dt>
                <dd className="mt-0.5 font-semibold text-[#1B2A4A]">
                  {form.instrument_title.trim() || (
                    <span className="font-normal italic text-[#64748B]">
                      Not entered yet
                    </span>
                  )}
                </dd>
                <dd className="text-[#64748B]">{form.notarial_act_type}</dd>
              </div>

              <div>
                <dt className="font-semibold uppercase tracking-wide text-[#64748B]">
                  Primary Parties
                </dt>
                <dd className="mt-0.5 line-clamp-3 whitespace-pre-line text-[#1C2434]">
                  {form.parties.trim() || (
                    <span className="italic text-[#64748B]">
                      Awaiting party names &amp; addresses
                    </span>
                  )}
                </dd>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-[#DFD7C8] pt-2.5">
                <div>
                  <dt className="font-semibold uppercase tracking-wide text-[#64748B]">
                    Date &amp; Time
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[#1C2434]">
                    {form.notarized_at
                      ? formatEntryDateTime(form.notarized_at)
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold uppercase tracking-wide text-[#64748B]">
                    Amount Paid
                  </dt>
                  <dd className="mt-0.5 font-mono font-bold tabular-nums text-[#065F46]">
                    {displayPaidPreview}
                  </dd>
                  <dd className="mt-1">
                    <PaymentTypePill paymentType={form.payment_type} />
                  </dd>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DFD7C8] pt-2.5 font-mono tabular-nums text-[#64748B]">
                <span>
                  AR: {form.acknowledgement_receipt.trim() || "None"}
                </span>
                <span>
                  Scans: {selectedFiles.length}
                </span>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
