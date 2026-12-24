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

/** "15:02", for a list that says the day above its entries. */
export function shownClock(at: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(new Date(at));
}

/** Gives a moment's day a name: "Today", "Yesterday" or "20 Dec 2026", on the device's clock unless a time zone is named. */
function dayNames(timeZone: string | undefined, now: Date): (at: string) => string {
  const format = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone });
  const today = format.format(now);
  // Noon of the calendar's day before: 24 hours back can miss it where the clock was just changed.
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(now).split("-").map(Number);
  const yesterday = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(Date.UTC(year, month - 1, day - 1, 12));
  return (at) => {
    const date = format.format(new Date(at));
    return date === today ? "Today" : date === yesterday ? "Yesterday" : date;
  };
}

/** The entries in the order they came, each day's under its name. */
export function byDay(entries: Entry[], timeZone?: string, now = new Date()): { day: string; entries: Entry[] }[] {
  const nameOf = dayNames(timeZone, now);
  const days: { day: string; entries: Entry[] }[] = [];
  for (const entry of entries) {
    const name = nameOf(entry.at);
    if (days.at(-1)?.day === name) days.at(-1)!.entries.push(entry);
    else days.push({ day: name, entries: [entry] });
  }
  return days;
}

type BackupNote = { at: string; details: string };
/** `made` is the last good backup, with its name and size, and `failed` the last failure since then, with its reason. `needsLook`: that, or none for two days, or none ever. */
export type LastBackup = { made: BackupNote | null; failed: BackupNote | null; needsLook: boolean };

/** What the page says about backups on top: how it stands, and the details behind it. */
export function backupText({ made, failed, needsLook }: LastBackup, timeZone?: string, now = new Date()): [state: string, details: string] {
  const nameOf = dayNames(timeZone, now);
  const when = made && `${nameOf(made.at).replace(/^[TY]/, (letter) => letter.toLowerCase())}, ${shownClock(made.at, timeZone)}`;
  if (when && !needsLook) return [`Last backup: ${when}`, made.details];
  const state = when ? `No backup since ${when}` : "No backup yet";
  if (failed) return [state, `The last try failed: ${failed.details}. It is tried again every hour.`];
  return [state, when ? "The site hasn't tried for two days. Its technical log may say why." : "The first one is made a few minutes after the site starts."];
}

export const LEVEL_NAMES: Record<Level, string> = { warning: "Warning", important: "Important", info: "Info" };
