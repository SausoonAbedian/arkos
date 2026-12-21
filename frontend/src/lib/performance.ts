import { fieldValue } from "./logs";
import { niceTop } from "./visits";

/** What one of the two apps did in a minute. In a chart's point each number is the highest that any of its minutes had. */
export type AppNumbers = { requests: number; notFound: number | null; failed: number; answerTime: number | null; processor: number; memory: number | null };
export type DatabaseNumbers = { processor: number; memory: number | null; credits: number | null };

/** One point of the charts, or one minute. A part that Azure didn't measure then is null, never zero. */
export type Point = { at: string; busiest: string | null; website: AppNumbers | null; api: AppNumbers | null; database: DatabaseNumbers | null };

/** What the API sends for a range. `minutes` is how long one point is. */
export type Chart = { available: boolean; problem: string | null; now: string; oldest: string; from: string; to: string; minutes: number; points: Point[]; busiest: string | null };
export type Minutes = { problem: string | null; minutes: Point[] };

/** Both ends as moments, in milliseconds. `last` is set while the range is one of the ready ones, which end now. */
export type Range = { from: number; to: number; last?: number };

export const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Azure keeps 93 days. */
export const READY: readonly [label: string, length: number][] = [["1 hour", HOUR], ["6 hours", 6 * HOUR], ["24 hours", DAY], ["7 days", 7 * DAY], ["30 days", 30 * DAY], ["93 days", 93 * DAY]];

/** A range can't be shorter than this. */
export const SHORTEST = 10 * MINUTE;

export const lastOf = (length: number, now = Date.now()): Range => ({ from: now - length, to: now, last: length });

export type Part = "website" | "api" | "database";
export const PARTS: readonly Part[] = ["website", "api", "database"];
export const PART: Record<Part, { name: string; color: string }> = {
  website: { name: "Website", color: "#338ced" },
  api: { name: "API", color: "#e76624" },
  database: { name: "Database", color: "#00a888" },
};

export type NumberKey = "requests" | "notFound" | "failed" | "answerTime" | "processor" | "memory";

/** The five charts, from top to bottom. Requests never reach the database directly, so it has only the last two. */
export const CHARTS: readonly { key: NumberKey; name: string; unit: string; parts: readonly Part[] }[] = [
  { key: "requests", name: "Requests", unit: "per minute", parts: ["website", "api"] },
  { key: "failed", name: "Failed requests", unit: "per minute, the site answered with an error", parts: ["website", "api"] },
  { key: "answerTime", name: "Answer time", unit: "average, in milliseconds", parts: ["website", "api"] },
  { key: "processor", name: "Processor", unit: "% of what it may use", parts: PARTS },
  { key: "memory", name: "Memory", unit: "% of what it may use", parts: PARTS },
];

/** Everything about one minute, as the box shows it. */
export const IN_FULL: readonly [key: NumberKey, name: string][] = [["requests", "Requests"], ["notFound", "Not found"], ["failed", "Failed"], ["answerTime", "Answer time"], ["processor", "Processor"], ["memory", "Memory"]];
/** The same without the answers 400 to 499, which a chart's point doesn't have. */
export const IN_SHORT: readonly [key: NumberKey, name: string][] = [["requests", "Requests"], ["failed", "Failed"], ["answerTime", "Answer"], ["processor", "Processor"], ["memory", "Memory"]];

const isPercent = (key: NumberKey) => key === "processor" || key === "memory";

/** A number of one part at one point. Undefined where that part has no such number at all; null where it wasn't measured. */
export function valueOf(point: Point, part: Part, key: NumberKey): number | null | undefined {
  if (part === "database") return isPercent(key) ? (point.database?.[key as "processor" | "memory"] ?? null) : undefined;
  return point[part]?.[key] ?? null;
}

/** "412", "2,356 ms", "98%", or a dash for a number that wasn't measured or doesn't exist, such as an answer time without a request. */
export function shown(key: NumberKey, value: number | null | undefined): string {
  if (value === undefined) return "";
  if (value === null) return "–";
  return isPercent(key) ? `${Math.round(value)}%` : key === "answerTime" ? `${value.toLocaleString("en")} ms` : value.toLocaleString("en");
}

/** The chart's top line: 100% for a share, unless it was passed; otherwise the next round number above the highest point. */
export function topOf(points: Point[], parts: readonly Part[], key: NumberKey): number {
  const most = Math.max(0, ...points.flatMap((point) => parts.map((part) => valueOf(point, part, key) ?? 0)));
  return isPercent(key) ? Math.max(100, niceTop(most)) : niceTop(most);
}

/**
 * The line of one part through one chart, as an SVG path. Where the part wasn't measured the line stops, and starts again after
 * it: a gap, never a zero. An answer time exists only where something was answered, so it stands up from the bottom line there
 * and goes back down after it, instead of running straight through the hours in which nobody asked.
 */
export function linePath(points: Point[], part: Part, key: NumberKey, top: number, width: number, height: number): string {
  let [path, drawing] = ["", false];
  const x = (i: number) => (((i + 0.5) / points.length) * width).toFixed(1);
  const stands = key === "answerTime";
  points.forEach((point, i) => {
    const value = valueOf(point, part, key);
    if (value === null || value === undefined) {
      if (drawing && stands) path += `L${x(i - 1)} ${height}`;
      drawing = false;
      return;
    }
    path += `${drawing ? "L" : stands ? `M${x(i)} ${height}L` : "M"}${x(i)} ${(height - (Math.min(value, top) / top) * height).toFixed(1)}`;
    drawing = true;
  });
  return drawing && stands ? `${path}L${x(points.length - 1)} ${height}` : path;
}

/** The point a moment is in, or -1 when it is outside the chart. */
export function indexOf({ from, minutes, points }: Pick<Chart, "from" | "minutes" | "points">, at: number): number {
  const i = Math.floor((at - Date.parse(from)) / (minutes * MINUTE));
  return i >= 0 && i < points.length ? i : -1;
}

/** Nothing of the point was measured: Azure has no numbers for that time. */
export const unmeasured = (point: Point) => point.website === null && point.api === null && point.database === null;

/** "5 minutes", "1 hour", "6 hours", "1 day". */
export function lengthText(minutes: number): string {
  const [count, unit] = minutes >= 1440 ? [minutes / 1440, "day"] : minutes >= 60 ? [minutes / 60, "hour"] : [minutes, "minute"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export const hintText = (minutes: number) =>
  minutes === 1 ? "Every minute is one point. Click a minute to see it in full." : `One point is the highest minute of ${lengthText(minutes)}. Drag across a chart to look closer.`;

/** How long a range takes to read: every minute of it comes from Azure. */
export function waitText({ from, to }: Range): string {
  const days = (to - from) / DAY;
  return days > 31 ? "Reading every minute of this period from Azure. This takes up to half a minute." : days > 7 ? "Reading every minute of this period from Azure. This takes a few seconds." : "Reading from Azure…";
}

/** What the page says when Azure sent no numbers. */
export const azureSaid = (problem: string) => (problem === "nothing" ? "Azure didn't answer." : `Azure answered: ${problem}.`);

const format = (options: Intl.DateTimeFormatOptions, timeZone?: string) => new Intl.DateTimeFormat("en-GB", { hourCycle: "h23", timeZone, ...options });

/** "14:32", on the device's clock unless a time zone is named. */
export const clock = (at: number | string, zone?: string) => format({ hour: "2-digit", minute: "2-digit" }, zone).format(new Date(at));
/** "14:30:12" */
export const clockToSecond = (at: number | string, zone?: string) => format({ hour: "2-digit", minute: "2-digit", second: "2-digit" }, zone).format(new Date(at));
/** "21 Dec" */
export const dayText = (at: number | string, zone?: string) => format({ day: "numeric", month: "short" }, zone).format(new Date(at));
const dayWithYear = (at: number, zone?: string) => format({ day: "numeric", month: "short", year: "numeric" }, zone).format(new Date(at));
/** "21 Dec, 14:32" */
export const minuteText = (at: number | string, zone?: string) => `${dayText(at, zone)}, ${clock(at, zone)}`;

/** "21 Dec 2026, 09:10 – 15:10", or with both days when the range covers more than one. */
export function rangeText({ from, to }: Pick<Range, "from" | "to">, zone?: string): string {
  // The end is the moment after the last minute, so a range up to midnight still ends on its own day.
  return dayWithYear(from, zone) === dayWithYear(to - 1, zone)
    ? `${dayWithYear(from, zone)}, ${clock(from, zone)} – ${clock(to, zone)}`
    : `${minuteText(from, zone)} – ${dayWithYear(to, zone)}, ${clock(to, zone)}`;
}

/** The label of a point: its minute, or the stretch it covers. */
export const pointText = (at: string, minutes: number, zone?: string) =>
  minutes === 1 ? minuteText(at, zone) : `${minuteText(at, zone)} – ${clock(Date.parse(at) + minutes * MINUTE, zone)}`;

/** Five moments along the time line: clock times in a short range, days in a long one. */
export function axisLabels({ from, to }: Pick<Range, "from" | "to">, zone?: string): string[] {
  return [0, 0.25, 0.5, 0.75, 1].map((share) => {
    const at = from + Math.round(((to - from) * share) / MINUTE) * MINUTE;
    return to - from > 2 * DAY ? dayText(at, zone) : clock(at, zone);
  });
}

/** "UTC+04:00": how far the device's clock is from UTC at that moment. */
export function utcOffset(at: Date): string {
  const minutes = -at.getTimezoneOffset();
  const two = (value: number) => String(Math.floor(value)).padStart(2, "0");
  return `UTC${minutes < 0 ? "-" : "+"}${two(Math.abs(minutes) / 60)}:${two(Math.abs(minutes) % 60)}`;
}

/** The day a moment is on, on the device's clock: "2026-12-21". */
export const dayOf = (at: number) => fieldValue(new Date(at)).slice(0, 10);
/** What a time field holds for a moment: "14:32". */
export const timeOf = (at: number) => fieldValue(new Date(at)).slice(11, 16);
/** The moment a day and a time mean on the device's clock. */
export const momentOf = (day: string, time = "00:00") => new Date(`${day}T${time}:00`).getTime();

/** Keeps a range inside what Azure has, at least ten minutes long, and no longer one of the ready ones. */
export function within({ from, to }: Pick<Range, "from" | "to">, oldest: number, now: number): Range {
  const end = Math.max(Math.min(to, now), oldest + SHORTEST);
  return { from: Math.min(Math.max(from, oldest), end - SHORTEST), to: end };
}

const ends = ({ from, to }: Pick<Range, "from" | "to">) => new URLSearchParams({ from: new Date(from).toISOString(), to: new Date(to).toISOString() });

export const chartPath = (range: Range) => `/performance?${ends(range)}`;

/** The minutes around one, so that a step to the minute before or after needs no new question. */
export const AROUND = 30 * MINUTE;
export const minutesPath = (from: number, to: number) => `/performance/minutes?${ends({ from, to })}`;

/** One row per minute. The file's times are on the clock of that time zone, each with its own distance from UTC. */
export function exportPath(range: Range, zone: string): string {
  const query = ends(range);
  query.set("zone", zone);
  return `/performance/export?${query}`;
}

/** The log entries from five minutes before a minute to five minutes after it. */
export const NEAR = 5 * MINUTE;
export const logsNearPath = (minute: number) => `/logs?${ends({ from: minute - NEAR, to: minute + NEAR + MINUTE - 1000 })}`;
