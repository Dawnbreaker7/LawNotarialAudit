import type { EntryAttachment } from "@/types/database";

const MANILA_TIMEZONE = "Asia/Manila";

const MANILA_PARTS_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const MANILA_TIME_12H_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const MIME_TO_EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const GENERIC_BASE_NAME_REGEX =
  /^(?:(?:screenshot|whatsapp[-_\s]*image|camscanner|pxl|dsc|mvimg)(?:[-_\s.].*)?|(?:image|img|photo|scan|file|document|doc|capture|untitled|camera|pic|picture|attachment|download)(?:[-_\s()]*\d+[-_\s()]*)*)$/i;

export interface ManilaDateTimeParts {
  dateFolder: string; // YYYY-MM-DD
  timeStamp: string; // HH-mm-ss
}

/**
 * Formats a Date or ISO timestamp strictly in Philippine Time (Asia/Manila, UTC+8).
 */
export function getManilaDateTimeParts(
  input?: Date | string | null
): ManilaDateTimeParts {
  const parsed =
    input instanceof Date
      ? input
      : typeof input === "string" && input.trim() !== ""
        ? new Date(input)
        : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  const partMap = new Map<string, string>();
  for (const part of MANILA_PARTS_FORMATTER.formatToParts(safeDate)) {
    if (part.type !== "literal") {
      partMap.set(part.type, part.value);
    }
  }

  const year = partMap.get("year") ?? "1970";
  const month = (partMap.get("month") ?? "01").padStart(2, "0");
  const day = (partMap.get("day") ?? "01").padStart(2, "0");
  const rawHour = partMap.get("hour") ?? "00";
  const hour = (rawHour === "24" ? "00" : rawHour).padStart(2, "0");
  const minute = (partMap.get("minute") ?? "00").padStart(2, "0");
  const second = (partMap.get("second") ?? "00").padStart(2, "0");

  return {
    dateFolder: `${year}-${month}-${day}`,
    timeStamp: `${hour}-${minute}-${second}`,
  };
}

/**
 * Formats an ISO upload timestamp as "YYYY-MM-DD • hh:mm AM/PM" in Philippine Time.
 */
export function formatPhtUploadTimestamp(
  input?: string | Date | null
): string {
  if (!input) return "—";
  const parsed = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    return typeof input === "string" ? input : "—";
  }
  const { dateFolder } = getManilaDateTimeParts(parsed);
  const time12h = MANILA_TIME_12H_FORMATTER.format(parsed);
  return `${dateFolder} • ${time12h}`;
}

/**
 * Trims whitespace, strips diacritics/special characters, replaces spaces/punctuation
 * with single hyphens, removes leading/trailing hyphens, and enforces maxLength.
 */
export function sanitizeSegment(value: string, maxLength = 35): string {
  if (!value || maxLength <= 0) return "";
  const ascii = value
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");

  const hyphenated = ascii
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (hyphenated.length <= maxLength) {
    return hyphenated;
  }

  return hyphenated.slice(0, maxLength).replace(/-+$/g, "");
}

/**
 * Extracts the primary party/client name from multi-line entry parties text.
 */
export function extractPrimaryPersonName(rawParties?: string | null): string {
  if (!rawParties) return "";
  const lines = rawParties
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return "";
  return lines[0].replace(/^(?:\d+[.)]\s*|[-*•]\s+)/, "").trim();
}

export function splitFilenameAndExtension(
  rawFilename: string,
  mimeType?: string | null
): { baseName: string; ext: string } {
  const leaf = rawFilename.split(/[\\/]/).pop()?.trim() ?? "";
  const lastDot = leaf.lastIndexOf(".");
  let rawBase = leaf;
  let rawExt = "";

  if (lastDot > 0 && lastDot < leaf.length - 1) {
    rawBase = leaf.slice(0, lastDot);
    rawExt = leaf.slice(lastDot + 1);
  }

  const normalizedExt = rawExt.toLowerCase().replace(/[^a-z0-9]/g, "");
  const fallbackExt =
    (mimeType ? MIME_TO_EXTENSION[mimeType.toLowerCase()] : undefined) ?? "bin";

  return {
    baseName: rawBase,
    ext: normalizedExt || fallbackExt,
  };
}

export function isGenericFilenameBase(baseName: string): boolean {
  const trimmed = baseName.trim();
  if (!trimmed) return true;
  return GENERIC_BASE_NAME_REGEX.test(trimmed);
}

export interface BuildAuditAttachmentOptions {
  branchCode: string;
  bookNo: number | string;
  entryNumber: number | string;
  personName?: string | null;
  documentTitle?: string | null;
  fileLabel?: string | null;
  originalFilename: string;
  mimeType?: string | null;
  uploadedAt?: Date | string | null;
  uniqueSuffix?: string | null;
}

export interface AuditAttachmentTarget {
  dateFolder: string;
  timeStamp: string;
  personSegment: string;
  fileSegment: string;
  ext: string;
  directoryPrefix: string;
  standardizedFilename: string;
  storagePath: string;
}

export function buildAuditAttachmentTarget(
  options: BuildAuditAttachmentOptions
): AuditAttachmentTarget {
  const { dateFolder, timeStamp } = getManilaDateTimeParts(options.uploadedAt);

  const safeBranchCode =
    options.branchCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "") || "BRANCH";
  const safeBookNo = String(options.bookNo).trim() || "0";
  const safeEntryNo = String(options.entryNumber).trim() || "0";

  const primaryPerson = extractPrimaryPersonName(options.personName);
  const personSegment =
    sanitizeSegment(primaryPerson, 35) || "Unassigned-Client";

  const { baseName, ext } = splitFilenameAndExtension(
    options.originalFilename,
    options.mimeType
  );

  const rawCustomLabel = options.fileLabel?.trim() ?? "";
  const customLabelSegment =
    rawCustomLabel && !isGenericFilenameBase(rawCustomLabel)
      ? sanitizeSegment(rawCustomLabel, 35)
      : "";
  const originalBaseSegment = !isGenericFilenameBase(baseName)
    ? sanitizeSegment(baseName, 35)
    : "";
  const titleSegment = options.documentTitle
    ? sanitizeSegment(options.documentTitle, 35)
    : "";
  const fallbackCustomOrBase =
    sanitizeSegment(rawCustomLabel, 35) || sanitizeSegment(baseName, 35);

  const fileSegment =
    customLabelSegment ||
    originalBaseSegment ||
    titleSegment ||
    fallbackCustomOrBase ||
    "Attachment";

  const rawSuffix = options.uniqueSuffix?.trim() ?? "";
  const suffixSegment = rawSuffix
    ? rawSuffix.startsWith("-")
      ? rawSuffix
      : `-${rawSuffix}`
    : "";

  const standardizedFilename = `${dateFolder}_${timeStamp}_Book${safeBookNo}-Entry${safeEntryNo}_${personSegment}_${fileSegment}${suffixSegment}.${ext}`;
  const directoryPrefix = `${safeBranchCode}/${dateFolder}/Book-${safeBookNo}_Entry-${safeEntryNo}_${personSegment}`;
  const storagePath = `${directoryPrefix}/${standardizedFilename}`;

  return {
    dateFolder,
    timeStamp,
    personSegment,
    fileSegment,
    ext,
    directoryPrefix,
    standardizedFilename,
    storagePath,
  };
}

export function getAttachmentDisplayName(
  attachment: Pick<EntryAttachment, "file_name" | "name">
): string {
  return (attachment.name ?? attachment.file_name ?? "").trim() || "attachment";
}
