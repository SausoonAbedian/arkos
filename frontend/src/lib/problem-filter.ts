import { DIFFICULTIES, type Difficulty, type Problem } from "./tracked";

export const COLUMNS = ["number", "problem", "difficulty", "lastSolved", "accepted", "others"] as const;
export type Column = (typeof COLUMNS)[number];

/** For a column of numbers: one exact number, or everything from one number to another. Either end may be left open. */
export type NumberFilter = { is?: number; from?: number; to?: number };

export type Filters = {
  number: NumberFilter;
  /** Any part of the name. */
  problem: string;
  /** None chosen means all of them. */
  difficulty: Difficulty[];
  /** Days as the visitor's calendar has them, "2026-12-18", both included. The same day twice is that one day. */
  lastSolved: { from?: string; to?: string };
  accepted: NumberFilter;
  others: NumberFilter;
};

export type Sort = { column: Column; descending: boolean };

export const NO_FILTERS: Filters = { number: {}, problem: "", difficulty: [], lastSolved: {}, accepted: {}, others: {} };
/** The order the list arrives in. */
export const NEWEST_FIRST: Sort = { column: "lastSolved", descending: true };

const isSet = (filter: object) => Object.values(filter).some((value) => value !== undefined && value !== "");

export function isFiltered(filters: Filters, column: Column): boolean {
  if (column === "problem") return filters.problem.trim() !== "";
  if (column === "difficulty") return filters.difficulty.length > 0;
  return isSet(filters[column]);
}

/** The day a moment falls on where the visitor is. */
export function localDay(at: string): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const fits = (value: number, { is, from, to }: NumberFilter) => (is === undefined || value === is) && (from === undefined || value >= from) && (to === undefined || value <= to);

const ORDER: Record<Column, (a: Problem, b: Problem) => number> = {
  number: (a, b) => a.number - b.number,
  problem: (a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base", numeric: true }),
  // Easy, medium, hard, and not by their names.
  difficulty: (a, b) => DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty),
  lastSolved: (a, b) => Date.parse(a.lastSolvedAt) - Date.parse(b.lastSolvedAt),
  accepted: (a, b) => a.accepted - b.accepted,
  others: (a, b) => a.others - b.others,
};

/** The problems that pass every filter, in the chosen order. Equal ones keep the order they arrived in. */
export function showProblems(problems: Problem[], filters: Filters, sort: Sort = NEWEST_FIRST): Problem[] {
  const name = filters.problem.trim().toLowerCase();
  const { from, to } = filters.lastSolved;
  const found = problems.filter((problem) => {
    if (!fits(problem.number, filters.number) || !fits(problem.accepted, filters.accepted) || !fits(problem.others, filters.others)) return false;
    if (name && !problem.title.toLowerCase().includes(name)) return false;
    if (filters.difficulty.length > 0 && !filters.difficulty.includes(problem.difficulty)) return false;
    if (!from && !to) return true;
    const day = localDay(problem.lastSolvedAt);
    return (!from || day >= from) && (!to || day <= to);
  });
  const order = ORDER[sort.column];
  return found.sort((a, b) => (sort.descending ? order(b, a) : order(a, b)));
}
