const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

export const MANILA_TIMEZONE = "Asia/Manila";

const EXPLICIT_TZ_REGEX = /(?:Z|[+-]\d{2}:\d{2}|[+-]\d{4})$/i;
const NAIVE_MINUTE_REGEX = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})$/;
const NAIVE_SECOND_REGEX =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses a timestamp or naive datetime-local string as Philippine Time (UTC+8)
 * and returns a normalized UTC ISO string, or null if invalid.
 */
export function parseManilaTimestampToIso(value: string): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  let normalized = trimmed;
  if (EXPLICIT_TZ_REGEX.test(trimmed)) {
    normalized = trimmed;
  } else if (NAIVE_MINUTE_REGEX.test(trimmed)) {
    const [, datePart, timePart] = trimmed.match(NAIVE_MINUTE_REGEX)!;
    normalized = `${datePart}T${timePart}:00+08:00`;
  } else if (NAIVE_SECOND_REGEX.test(trimmed)) {
    const [, datePart, timePart] = trimmed.match(NAIVE_SECOND_REGEX)!;
    normalized = `${datePart}T${timePart}+08:00`;
  } else if (DATE_ONLY_REGEX.test(trimmed)) {
    normalized = `${trimmed}T00:00:00+08:00`;
  }

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function toValidDate(input?: Date | string | null): Date | null {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === "string") {
    const iso = parseManilaTimestampToIso(input);
    if (!iso) return null;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return new Date();
}

/**
 * Formats a Date or timestamp into `YYYY-MM-DDTHH:mm` in Asia/Manila (UTC+8)
 * for `<input type="datetime-local">` controls.
 */
export function formatManilaDateTimeInputValue(
  input?: Date | string | null
): string {
  const date = toValidDate(input);
  if (!date) return "";
  const manila = new Date(date.getTime() + MANILA_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${manila.getUTCFullYear()}-${pad(manila.getUTCMonth() + 1)}-${pad(
    manila.getUTCDate()
  )}T${pad(manila.getUTCHours())}:${pad(manila.getUTCMinutes())}`;
}

/**
 * Returns the `YYYY-MM-DD` calendar date key in Asia/Manila (UTC+8).
 */
export function getManilaDateKey(input?: Date | string | null): string {
  const date = toValidDate(input);
  if (!date) return "";
  const manila = new Date(date.getTime() + MANILA_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${manila.getUTCFullYear()}-${pad(manila.getUTCMonth() + 1)}-${pad(
    manila.getUTCDate()
  )}`;
}

/**
 * Returns `YYYY-MM-DD` for Today and Yesterday in Asia/Manila (UTC+8).
 */
export function getManilaTodayAndYesterdayKeys(now = new Date()): {
  today: string;
  yesterday: string;
} {
  const today = getManilaDateKey(now);
  const yesterday = getManilaDateKey(new Date(now.getTime() - 86_400_000));
  return { today, yesterday };
}

/**
 * Computes exact UTC ISO start (`00:00:00.000+08:00`) and end (`23:59:59.999+08:00`)
 * boundaries for a given `YYYY-MM-DD` calendar day in Asia/Manila.
 */
export function getManilaDayBounds(
  ymd: string
): { startIso: string; endIso: string } | null {
  const trimmed = ymd.trim();
  if (!DATE_ONLY_REGEX.test(trimmed)) return null;
  const start = new Date(`${trimmed}T00:00:00.000+08:00`);
  const end = new Date(`${trimmed}T23:59:59.999+08:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}
