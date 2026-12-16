import { expect, test } from "vitest";
import { everyWhile, findProblems, languageShares, ringParts, type Problem } from "./tracked";

const problem = (number: number, title: string, difficulty: Problem["difficulty"]): Problem => ({
  number, title, difficulty, slug: title.toLowerCase().replaceAll(" ", "-"), lastSolvedAt: "2026-01-01T00:00:00Z", submissions: 1,
});
const problems = [problem(1, "Two Sum", "easy"), problem(146, "LRU Cache", "medium"), problem(15, "3Sum", "medium"), problem(4, "Median of Two Sorted Arrays", "hard")];
const numbers = (found: Problem[]) => found.map(({ number }) => number);

test("problems are found by number, by name and by difficulty", () => {
  expect(numbers(findProblems(problems, ""))).toEqual([1, 146, 15, 4]);
  expect(numbers(findProblems(problems, "1"))).toEqual([1, 146, 15]);
  expect(numbers(findProblems(problems, "#146"))).toEqual([146]);
  expect(numbers(findProblems(problems, " two "))).toEqual([1, 4]);
  expect(numbers(findProblems(problems, "sum", "medium"))).toEqual([15]);
  expect(findProblems(problems, "nothing like it")).toEqual([]);
});

test("the ring's parts follow each other and fill it", () => {
  const parts = ringParts({ easy: 2, medium: 1, hard: 1 });
  expect(parts.map(({ start, share }) => [start, share])).toEqual([[0, 0.5], [0.5, 0.25], [0.75, 0.25]]);
  expect(ringParts({ easy: 0, medium: 0, hard: 0 }).every(({ share }) => share === 0)).toBe(true);
});

test("language shares leave out traces", () => {
  expect(languageShares([{ name: "C#", bytes: 9970 }, { name: "Shell", bytes: 30 }])).toEqual([{ name: "C#", percent: 100 }]);
  expect(languageShares([])).toEqual([]);
});

test("intervals read naturally", () => {
  expect([30, 60, 360, 1440, 10080].map(everyWhile)).toEqual(["every 30 minutes", "every hour", "every 6 hours", "every day", "every 7 days"]);
});
