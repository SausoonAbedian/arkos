export type NamedCount = { name: string; count: number };
export type DayCount = { day: string; count: number };
export type CountryFile = { hasKey: boolean; fileDate: string | null; checkedAt: string | null; problem: "keyRefused" | "rateLimited" | "unreachable" | null };
export type Visits = {
  from: string;
  to: string;
  days: DayCount[];
  pages: NamedCount[];
  countries: NamedCount[];
  devices: NamedCount[];
  downloads: NamedCount[];
  countryFile: CountryFile;
};

/** More bars than this become too thin to point at. */
const MOST_BARS = 92;

export type Bar = { label: string; count: number };

const format = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** One bar per day, or per month when there are too many days. */
export function toBars(days: DayCount[]): Bar[] {
  if (days.length <= MOST_BARS) return days.map(({ day, count }) => ({ label: format(day, { day: "numeric", month: "short", year: "numeric" }), count }));
  const months = new Map<string, number>();
  for (const { day, count } of days) months.set(day.slice(0, 7), (months.get(day.slice(0, 7)) ?? 0) + count);
  return [...months].map(([month, count]) => ({ label: format(`${month}-01`, { month: "long", year: "numeric" }), count }));
}

/** The next round number up, so the chart's top line is easy to read. */
export function niceTop(most: number): number {
  if (most <= 4) return 4;
  const size = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 3, 4, 5, 6, 8, 10].map((step) => step * size).find((top) => top >= most)!;
}

/** Today's date in UTC, the way the counts are kept, moved by some days. */
export function dayFromToday(offset: number, now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset)).toISOString().slice(0, 10);
}

const countryNames = new Intl.DisplayNames("en", { type: "region" });
export const countryName = (code: string) => (code === "ZZ" ? "Unknown" : (countryNames.of(code) ?? code));
