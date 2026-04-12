import { DateTime } from "luxon";

export function nowUtcIso(): string {
  return DateTime.utc().toISO() ?? "";
}

export function formatInTimezone(isoUtc: string, timezone: string): string {
  const dt = DateTime.fromISO(isoUtc, { zone: "utc" }).setZone(timezone);
  return dt.toFormat("yyyy-MM-dd HH:mm");
}
