/**
 * Shared date/time helpers pinned explicitly to Asia/Manila (UTC+08:00, no
 * DST). All database timestamps remain UTC `timestamptz` strings; conversion
 * happens only at display, CSV export, and query date-boundary layers.
 *
 * Formatting uses explicit Intl.DateTimeFormat parts rather than host-local
 * methods so server-rendered HTML and client hydration always match.
 */

const MANILA_TIME_ZONE = "Asia/Manila";
const MANILA_OFFSET = "+08:00";

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

const MANILA_PARTS_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

type ManilaParts = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
};

function parseDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getManilaParts(date: Date): ManilaParts {
  const map: Record<string, string> = {};
  for (const part of MANILA_PARTS_FORMATTER.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }

  const hour = map.hour === "24" ? "00" : (map.hour ?? "00");
  return {
    year: map.year ?? "1970",
    month: map.month ?? "01",
    day: map.day ?? "01",
    hour: hour.padStart(2, "0"),
    minute: (map.minute ?? "00").padStart(2, "0"),
  };
}

function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function formatTimeFromParts(parts: ManilaParts): string {
  const hour24 = Number(parts.hour) % 24;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const period = hour24 < 12 ? "AM" : "PM";
  return `${hour12}:${parts.minute} ${period}`;
}

function formatDateFromParts(parts: ManilaParts): string {
  const month = MONTHS_SHORT[Number(parts.month) - 1] ?? parts.month;
  return `${month} ${Number(parts.day)}, ${parts.year}`;
}

/**
 * `YYYY-MM-DD` calendar date for an instant in Asia/Manila. Defaults to now.
 */
export function getManilaDateKey(
  value: Date | string | number | null = new Date(),
): string {
  const date = parseDate(value);
  if (!date) return "";
  const parts = getManilaParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Converts a `YYYY-MM-DD` Manila calendar date into exact UTC ISO bounds
 * (`00:00:00.000+08:00` through `23:59:59.999+08:00`) for range queries.
 */
export function getManilaDayBoundsUtc(dateKey: string): { start: string; end: string } {
  if (!isValidDateKey(dateKey)) {
    throw new Error(`Invalid Manila date key: ${dateKey}`);
  }

  return {
    start: new Date(`${dateKey}T00:00:00.000${MANILA_OFFSET}`).toISOString(),
    end: new Date(`${dateKey}T23:59:59.999${MANILA_OFFSET}`).toISOString(),
  };
}

/** Shifts a `YYYY-MM-DD` date key by whole days (calendar arithmetic only). */
export function addDaysToDateKey(dateKey: string, delta: number): string {
  if (!isValidDateKey(dateKey)) {
    throw new Error(`Invalid Manila date key: ${dateKey}`);
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + delta));
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** Compact 12-hour Philippine Time, e.g. `7:36 PM`. */
export function formatTimePHT(value: string | Date | number | null | undefined): string {
  const date = parseDate(value);
  if (!date) return "—";
  return formatTimeFromParts(getManilaParts(date));
}

/** Readable date + 12-hour time, e.g. `Dec 17, 2026, 7:36 PM`. */
export function formatDateTimePHT(
  value: string | Date | number | null | undefined,
): string {
  const date = parseDate(value);
  if (!date) return "—";
  const parts = getManilaParts(date);
  return `${formatDateFromParts(parts)}, ${formatTimeFromParts(parts)}`;
}

/** Readable calendar date, e.g. `Dec 17, 2026`. */
export function formatDatePHT(value: string | Date | number | null | undefined): string {
  const date = parseDate(value);
  if (!date) return "—";
  return formatDateFromParts(getManilaParts(date));
}

/**
 * CSV-safe timestamp: `YYYY-MM-DD HH:mm PHT` (24-hour clock + literal PHT so
 * Excel treats it as text and keeps it chronologically sortable).
 */
export function formatCsvDateTimePHT(
  value: string | Date | number | null | undefined,
): string {
  const date = parseDate(value);
  if (!date) return "";
  const parts = getManilaParts(date);
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} PHT`;
}
