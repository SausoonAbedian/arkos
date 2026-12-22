export type CountryFile = { hasKey: boolean; fileDate: string | null; checkedAt: string | null; problem: "keyRefused" | "rateLimited" | "unreachable" | null };

/** What one bar is. "hourOfDay" adds all days up for each hour of the day. */
export type Unit = "hour" | "day" | "month" | "hourOfDay";

/** `at` is the bar it belongs to; null when the bars are hours and this count has none. `what` is a page, or a download's format. */
export type VisitRow = { at: string | null; what: string; country: string; device: string; count: number };

export type Visits = {
  /** The time zone the days and hours are in: the device's, or UTC if the server doesn't know it. */
  zone: string;
  from: string;
  fromHour: number;
  to: string;
  toHour: number;
  unit: Unit;
  /** Every bar from left to right, also the empty ones. */
  bars: string[];
  rows: VisitRow[];
  /** The stretch of the same length just before the range. */
  before: VisitRow[];
  /** Every country ever counted, in the order they first came. */
  countries: string[];
  /** The moment of the first hour that was counted as one. Earlier days are whole days in UTC. */
  hoursSince: string | null;
  today: string;
  countryFile: CountryFile;
};

/** Days as "2026-12-21", on the clock of the device. The first hour is 0 to 23; the last is 1 to 24, the hour the range ends at. */
export type Range = { from: string; fromHour: number; to: string; toHour: number };

export type ListKey = "country" | "what" | "device";
export type Ticks = Record<ListKey, ReadonlySet<string>>;

export const UNKNOWN = "ZZ";

/** Calculated to be as different from each other as 24 colors can be on the dark background. */
export const COUNTRY_COLORS = [
  "#338ced", "#e76624", "#00a888", "#d28e05", "#81fe4a", "#f1cbfe", "#ca15c4", "#6825ea", "#31eee8", "#c687cc", "#fad779", "#ba0135",
  "#79c316", "#057918", "#fb2b79", "#89428f", "#7dbbf0", "#f7a597", "#395eb2", "#9b61ea", "#858217", "#a6bd95", "#f755d9", "#b75c72",
];
const UNKNOWN_COLOR = "#6b6862";

/** A country's color comes from its place in the order countries first came, so it stays the same whatever is filtered. */
export function countryColors(order: string[]): (country: string) => string {
  const known = order.filter((country) => country !== UNKNOWN);
  return (country) => {
    const place = known.indexOf(country);
    return place < 0 ? UNKNOWN_COLOR : COUNTRY_COLORS[place % COUNTRY_COLORS.length];
  };
}

const DAY = 86_400_000;
const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toDay = (at: number) => new Date(at).toISOString().slice(0, 10);

export const addDays = (day: string, days: number) => toDay(time(day) + days * DAY);

export function addMonths(month: string, months: number): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + months, 1)).toISOString().slice(0, 7);
}

/** The device's time zone, such as "Asia/Yerevan". The counts are kept in UTC and shown on this clock. */
export const deviceZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The day it is in a time zone. */
export function todayIn(zone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((found) => found.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function presets(today: string): { label: string; range: Range }[] {
  const whole = (from: string, to: string): Range => ({ from, fromHour: 0, to, toHour: 24 });
  const month = today.slice(0, 7);
  return [
    { label: "Today", range: whole(today, today) },
    { label: "30 days", range: whole(addDays(today, -29), today) },
    { label: "90 days", range: whole(addDays(today, -89), today) },
    { label: "This month", range: whole(`${month}-01`, today) },
    { label: "Last month", range: whole(`${addMonths(month, -1)}-01`, addDays(`${month}-01`, -1)) },
    { label: "12 months", range: whole(addDays(today, -364), today) },
  ];
}

export const sameRange = (one: Range, other: Range) => one.from === other.from && one.to === other.to && one.fromHour === other.fromHour && one.toHour === other.toHour;

/** A range needs at least one hour, with its start before its end. */
export const isRange = ({ from, fromHour, to, toHour }: Range) => from < to || (from === to && fromHour < toHour);

/** The weeks of a month, Monday first: empty places, then its days. */
export function monthDays(month: string): { lead: number; days: string[] } {
  const first = time(`${month}-01`);
  const length = (time(`${addMonths(month, 1)}-01`) - first) / DAY;
  return { lead: (new Date(first).getUTCDay() + 6) % 7, days: Array.from({ length }, (_, i) => toDay(first + i * DAY)) };
}

const format = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(time(day));
const short = (day: string) => format(day, { day: "numeric", month: "short" });
export const longDay = (day: string) => format(day, { day: "numeric", month: "short", year: "numeric" });
export const monthName = (month: string) => format(`${month}-01`, { month: "long", year: "numeric" });
export const hourName = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/** The year stands once, at the end, unless the range starts in another one. */
export function rangeText({ from, fromHour, to, toHour }: Range): string {
  const start = from.slice(0, 4) === to.slice(0, 4) ? short(from) : longDay(from);
  if (fromHour === 0 && toHour === 24) return from === to ? longDay(from) : `${start} – ${longDay(to)}`;
  return `${start}, ${hourName(fromHour)} – ${longDay(to)}, ${hourName(toHour)}`;
}

/** What a bar is called: "21 Dec, 14:00", "21 Dec 2026", "Dec 2026", or "14:00" for an hour of the day. */
export function barLabel(unit: Unit, key: string): string {
  if (unit === "hour") return `${short(key.slice(0, 10))}, ${key.slice(11)}`;
  if (unit === "hourOfDay") return key;
  return unit === "day" ? longDay(key) : format(`${key}-01`, { month: "short", year: "numeric" });
}

export const UNIT_TEXT: Record<Unit, string> = {
  hour: "One bar is one hour.",
  day: "One bar is one day.",
  month: "One bar is one month.",
  hourOfDay: "One bar is one hour of the day, with all chosen days added up.",
};

/** Whether a count is in, by what is ticked. A list with nothing ticked lets everything through. */
export const passes = (row: VisitRow, ticks: Ticks, except?: ListKey) =>
  (["country", "what", "device"] as const).every((key) => key === except || ticks[key].size === 0 || ticks[key].has(row[key]));

export const sum = (rows: VisitRow[]) => rows.reduce((total, { count }) => total + count, 0);

export type NamedCount = { name: string; count: number };

/**
 * One list of the filter panel. Its own ticks don't narrow it, or ticking one line would empty the others.
 * A ticked line stays, even at nothing, so it can be unticked. Unknown comes last.
 */
export function listCounts(rows: VisitRow[], ticks: Ticks, key: ListKey, always: string[] = []): NamedCount[] {
  const counts = new Map<string, number>([...always, ...ticks[key]].map((name) => [name, 0]));
  for (const row of rows) if (passes(row, ticks, key)) counts.set(row[key], (counts.get(row[key]) ?? 0) + row.count);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((one, other) => Number(one.name === UNKNOWN) - Number(other.name === UNKNOWN) || other.count - one.count || one.name.localeCompare(other.name));
}

export type Stack = { key: string; label: string; total: number; parts: NamedCount[] };

/** The bars, each split by country from the bottom up in the order of the colors, Unknown on top. */
export function toStacks({ unit, bars, countries }: Pick<Visits, "unit" | "bars" | "countries">, rows: VisitRow[]): Stack[] {
  const place = new Map(countries.filter((country) => country !== UNKNOWN).map((country, i) => [country, i]));
  const byBar = new Map(bars.map((key) => [key, new Map<string, number>()]));
  for (const { at, country, count } of rows) {
    const bar = at === null ? undefined : byBar.get(at);
    bar?.set(country, (bar.get(country) ?? 0) + count);
  }
  return bars.map((key) => {
    const parts = [...byBar.get(key)!].map(([name, count]) => ({ name, count })).sort((one, other) => (place.get(one.name) ?? Infinity) - (place.get(other.name) ?? Infinity));
    return { key, label: barLabel(unit, key), total: parts.reduce((total, { count }) => total + count, 0), parts };
  });
}

/** The next round number up, so the chart's top line is easy to read. */
export function niceTop(most: number): number {
  if (most <= 4) return 4;
  const size = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 3, 4, 5, 6, 8, 10].map((step) => step * size).find((top) => top >= most)!;
}

export const percent = (part: number, whole: number) => (!whole ? "0%" : part && part / whole < 0.01 ? "<1%" : `${Math.round((part / whole) * 100)}%`);

/** "▲ +20%" against the stretch before, or "0%" when the change rounds to nothing. Undefined when there was nothing to compare with. */
export function change(now: number, before: number): string | undefined {
  if (!before) return undefined;
  const points = Math.round((now / before - 1) * 100);
  if (points === 0) return "0%";
  return `${points > 0 ? "▲ +" : "▼ −"}${Math.abs(points)}%`;
}

const rangeQuery = ({ from, fromHour, to, toHour }: Range, zone: string) => new URLSearchParams({ from, fromHour: String(fromHour), to, toHour: String(toHour), zone });

export function visitsPath(range: Range, zone: string, downloads: boolean, busiest: boolean): string {
  const query = rangeQuery(range, zone);
  if (downloads) query.set("downloads", "true");
  if (busiest) query.set("busiest", "true");
  return `/visits?${query}`;
}

/** The file follows the filters. With nothing ticked the API puts page views and downloads in together. */
export function exportPath(range: Range, zone: string, downloads: boolean, ticks: Ticks): string {
  const query = rangeQuery(range, zone);
  if (downloads) query.set("downloads", "true");
  const lists = { countries: ticks.country, [downloads ? "files" : "pages"]: ticks.what, devices: ticks.device };
  for (const [name, ticked] of Object.entries(lists)) if (ticked.size > 0) query.set(name, [...ticked].join(","));
  return `/visits/export?${query}`;
}

const countryNames = new Intl.DisplayNames("en", { type: "region" });
export const countryName = (code: string) => (code === UNKNOWN ? "Unknown" : (countryNames.of(code) ?? code));
