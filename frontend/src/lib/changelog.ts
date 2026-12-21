import { textOf, type Block } from "./content";

export type ChangeKind = "new" | "fixed" | "changed";
export type Change = { id: string; kind: ChangeKind; title?: string | null; text?: string | null };
/** `date` is "2026-12-19". Only Admin's preview has versions without one. */
export type Version = { id: string; number: string; date: string; summary?: string | null; changes: Change[] };
/** What the API sends: ten versions at a time, the newest first. */
export type ChangelogPage = { versions: Version[]; page: number; pages: number };

export const KINDS: ChangeKind[] = ["new", "fixed", "changed"];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (date: string | null | undefined): date is string => !!date && DAY.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`));

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "19 December 2026" */
export const formatDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

const numberOf = (block: Block) => (textOf(block).title ?? "").trim().split(".").map((part) => Number(part) || 0);

/** The higher version number first. */
function byNumber(a: Block, b: Block): number {
  const [one, other] = [numberOf(a), numberOf(b)];
  for (let i = 0; i < Math.max(one.length, other.length); i++) {
    const difference = (other[i] ?? -1) - (one[i] ?? -1);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * The versions as Admin lists them: those without a date first, because they are still being written, then the newest
 * first, as the site shows them. The order they are stored in doesn't matter.
 */
export function inOrder(versions: Block[]): Block[] {
  return [...versions].sort((a, b) => {
    const [one, other] = [isDay(a.start) ? a.start : "9999", isDay(b.start) ? b.start : "9999"];
    return one === other ? byNumber(a, b) : one < other ? 1 : -1;
  });
}

/** A version as the site shows it, from the block Admin stores. */
export const versionOf = (block: Block): Version => ({
  id: block.id,
  number: textOf(block).title?.trim() ?? "",
  date: isDay(block.start) ? block.start : "",
  summary: textOf(block).subtitle?.trim(),
  changes: block.blocks.map((change) => ({
    id: change.id,
    kind: KINDS.find((kind) => kind === change.kind) ?? "changed",
    title: textOf(change).title?.trim(),
    text: textOf(change).body?.trim(),
  })),
});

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
