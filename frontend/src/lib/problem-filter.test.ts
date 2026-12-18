import { expect, test } from "vitest";
import { isFiltered, localDay, NO_FILTERS, showProblems, type Filters } from "./problem-filter";
import type { Difficulty, Problem } from "./tracked";

/** Times are written as the visitor's own clock has them, so the tests hold in every time zone. */
const at = (day: number, hour = 12, minute = 0) => new Date(2026, 0, day, hour, minute).toISOString();
const problem = (number: number, title: string, difficulty: Difficulty, lastSolvedAt: string, accepted = 1, others = 0): Problem => ({
  number, title, difficulty, slug: title.toLowerCase().replaceAll(" ", "-"), lastSolvedAt, accepted, others,
});
// Newest first, the way the list arrives.
const problems = [
  problem(42, "Trapping Rain Water", "hard", at(9), 2, 5),
  problem(15, "3Sum", "medium", at(7, 23, 59), 1, 3),
  problem(146, "LRU Cache", "medium", at(7, 0, 0), 3, 0),
  problem(1, "Two Sum", "easy", at(5), 1, 0),
  problem(4, "Median of Two Sorted Arrays", "hard", at(2), 1, 12),
];
const numbers = (filters: Partial<Filters>, sort?: Parameters<typeof showProblems>[2]) => showProblems(problems, { ...NO_FILTERS, ...filters }, sort).map(({ number }) => number);

test("without filters everything is shown, newest first", () => {
  expect(numbers({})).toEqual([42, 15, 146, 1, 4]);
});

test("a column of numbers takes one exact number or a range, open at either end", () => {
  expect(numbers({ number: { is: 1 } })).toEqual([1]);
  expect(numbers({ number: { from: 15, to: 146 } })).toEqual([42, 15, 146]);
  expect(numbers({ number: { to: 4 } })).toEqual([1, 4]);
  expect(numbers({ accepted: { from: 2 } })).toEqual([42, 146]);
  expect(numbers({ others: { is: 0 } })).toEqual([146, 1]);
  expect(numbers({ others: { from: 3, to: 5 } })).toEqual([42, 15]);
});

test("a name is found by any part of it, whatever the capitals", () => {
  expect(numbers({ problem: " two " })).toEqual([1, 4]);
  expect(numbers({ problem: "SUM" })).toEqual([15, 1]);
  expect(numbers({ problem: "nothing like it" })).toEqual([]);
});

test("difficulties are ticked, and none ticked means all", () => {
  expect(numbers({ difficulty: ["hard"] })).toEqual([42, 4]);
  expect(numbers({ difficulty: ["easy", "medium"] })).toEqual([15, 146, 1]);
  expect(numbers({ difficulty: [] })).toHaveLength(5);
});

test("days are the visitor's own, and the last day counts to its end", () => {
  const day = (n: number) => localDay(at(n));
  expect(day(7)).toBe("2026-01-07");
  expect(numbers({ lastSolved: { from: day(7), to: day(7) } })).toEqual([15, 146]);
  expect(numbers({ lastSolved: { from: day(5), to: day(7) } })).toEqual([15, 146, 1]);
  expect(numbers({ lastSolved: { from: day(7) } })).toEqual([42, 15, 146]);
  expect(numbers({ lastSolved: { to: day(5) } })).toEqual([1, 4]);
});

test("filters add up", () => {
  expect(numbers({ difficulty: ["hard"], others: { from: 10 } })).toEqual([4]);
  expect(numbers({ problem: "sum", difficulty: ["medium"], accepted: { is: 1 } })).toEqual([15]);
  expect(numbers({ problem: "sum", number: { from: 100 } })).toEqual([]);
});

test("any column sorts both ways, difficulty from easy to hard", () => {
  expect(numbers({}, { column: "number", descending: false })).toEqual([1, 4, 15, 42, 146]);
  expect(numbers({}, { column: "problem", descending: false })).toEqual([15, 146, 4, 42, 1]);
  expect(numbers({}, { column: "difficulty", descending: false })).toEqual([1, 15, 146, 42, 4]);
  expect(numbers({}, { column: "difficulty", descending: true })).toEqual([42, 4, 15, 146, 1]);
  expect(numbers({}, { column: "lastSolved", descending: false })).toEqual([4, 1, 146, 15, 42]);
  expect(numbers({}, { column: "accepted", descending: true })).toEqual([146, 42, 15, 1, 4]);
  expect(numbers({ difficulty: ["hard", "medium"] }, { column: "others", descending: true })).toEqual([4, 42, 15, 146]);
});

test("a column knows whether it is filtered", () => {
  const filters: Filters = { ...NO_FILTERS, problem: "  ", difficulty: ["easy"], accepted: { from: 2 }, lastSolved: { from: "" } };
  expect((["number", "problem", "difficulty", "lastSolved", "accepted", "others"] as const).filter((column) => isFiltered(filters, column))).toEqual(["difficulty", "accepted"]);
});
