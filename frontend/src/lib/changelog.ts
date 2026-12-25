export type ChangeKind = "new" | "fixed" | "changed";
/** What kind of change it is, what it is about, and a sentence or two. */
export type Change = [kind: ChangeKind, about: string, text: string];
/** `date` is "2026-12-19". */
export type Version = { number: string; date: string; summary: string; changes: Change[] };

const VERSIONS_PER_PAGE = 10;

/** One page of the versions, or null where there is none. */
export function pageOf(all: Version[], page: number): { versions: Version[]; page: number; pages: number } | null {
  const pages = Math.ceil(all.length / VERSIONS_PER_PAGE);
  return page < 1 || page > pages ? null : { versions: all.slice((page - 1) * VERSIONS_PER_PAGE, page * VERSIONS_PER_PAGE), page, pages };
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "19 December 2026" */
export const formatDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

/** Versions under the year they came out in, in the order given. */
export function byYear(versions: Version[]): { year: string; versions: Version[] }[] {
  const years: { year: string; versions: Version[] }[] = [];
  for (const version of versions) {
    const year = version.date.slice(0, 4);
    if (years.at(-1)?.year === year) years.at(-1)!.versions.push(version);
    else years.push({ year, versions: [version] });
  }
  return years;
}

/** The page numbers to offer: the first, the last, and those around the open one. null stands for a gap. */
export function pagesAround(page: number, pages: number): (number | null)[] {
  const wanted = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return wanted.flatMap((n, i) => (i > 0 && n - wanted[i - 1] > 1 ? [n - wanted[i - 1] === 2 ? n - 1 : null, n] : [n]));
}
