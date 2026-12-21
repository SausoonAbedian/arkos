export type Level = "info" | "important" | "warning";

export type Entry = { id: string; at: string; level: Level; area: string; event: string; details: string };

/** What the API sends: the newest entries of the range, how many the range holds, how many the whole log holds and may hold. */
export type Logs = { entries: Entry[]; count: number; total: number; most: number };

/** Both ends as the two fields hold them, on the device's clock: "2026-12-21T15:10:00". Without a start it is everything up to the end. */
export type Range = { from: string | null; to: string };

/** The ready ranges, counted back from now. Null is the whole log. */
export const QUICK: readonly [label: string, days: number | null][] = [["24 hours", 1], ["7 days", 7], ["30 days", 30], ["12 months", 365], ["Everything", null]];

/** From this share of the limit on, the page warns that the oldest entries will go. */
export const NEARLY_FULL = 0.8;

const two = (value: number) => String(value).padStart(2, "0");

/** What a date-and-time field holds for a moment, on the device's clock and to the second. */
export function fieldValue(time: Date): string {
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}T${two(time.getHours())}:${two(time.getMinutes())}:${two(time.getSeconds())}`;
}

export function lastDays(days: number | null, now = new Date()): Range {
  return { from: days === null ? null : fieldValue(new Date(now.getTime() - days * 24 * 60 * 60 * 1000)), to: fieldValue(now) };
}

/** The moment a field means, the same everywhere, or null while the field doesn't hold a whole date and time. */
export function instant(value: string): string | null {
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

/** A range can be asked for when its end is whole and its start, if it has one, isn't after it. */
export function problemWith({ from, to }: Range): string | undefined {
  const [start, end] = [from === null ? null : instant(from), instant(to)];
  if (end === null || (from !== null && start === null)) return "Fill in the whole date and time.";
  return start !== null && start > end ? "From is later than To." : undefined;
}

function ends({ from, to }: Range): URLSearchParams {
  const query = new URLSearchParams({ to: instant(to) ?? "" });
  if (from !== null) query.set("from", instant(from) ?? "");
  return query;
}

export function logsPath(range: Range, skip = 0): string {
  const query = ends(range);
  if (skip > 0) query.set("skip", String(skip));
  return `/logs?${query}`;
}

/** The file's times are on the clock of that time zone, each with its own distance from UTC. */
export function exportPath(range: Range, zone: string): string {
  const query = ends(range);
  query.set("zone", zone);
  return `/logs/export?${query}`;
}

/** "21 Dec 2026, 15:02:48", on the device's clock unless a time zone is named. */
export function shownTime(at: string | Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone }).format(new Date(at));
}

export const LEVEL_NAMES: Record<Level, string> = { warning: "Warning", important: "Important", info: "Info" };
