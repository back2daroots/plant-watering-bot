import { DateTime } from "luxon";

/**
 * Current time as ISO string in UTC.
 */
export function nowUtcIso(): string {
  return DateTime.utc().toISO() ?? "";
}

/**
 * Format an ISO UTC string for display in the given timezone.
 * Returns "YYYY-MM-DD HH:mm" in that timezone.
 */
export function formatInTimezone(isoUtc: string, timezone: string): string {
  const dt = DateTime.fromISO(isoUtc, { zone: "utc" }).setZone(timezone);
  return dt.toFormat("yyyy-MM-dd HH:mm");
}
