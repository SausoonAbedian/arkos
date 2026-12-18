import { expect, test } from "vitest";
import { everyWhile, languageShares, ringParts } from "./tracked";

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
