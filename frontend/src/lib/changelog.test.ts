import { expect, test } from "vitest";
import { byYear, formatDay, inOrder, isDay, pagesAround, versionOf, type Version } from "./changelog";
import type { Block } from "./content";

const block = (title: string, more: Partial<Block> = {}): Block => ({ id: title, text: { en: { title } }, ongoing: false, tags: [], blocks: [], ...more });
const version = (number: string, date: string): Version => ({ id: number, number, date, changes: [] });

test("a date is a whole day that exists", () => {
  expect(["2026-12-19", "2028-02-29"].map(isDay)).toEqual([true, true]);
  expect(["2026-12", "2026", "", null, undefined, "2026-13-01", "19 December 2026"].map(isDay)).toEqual(Array(7).fill(false));
  expect(formatDay("2026-12-19")).toBe("19 December 2026");
  expect(formatDay("2027-01-05")).toBe("5 January 2027");
});

test("Admin lists versions without a date first, then the newest, and the higher number on the same day", () => {
  const stored = [block("1.0.0", { start: "2026-12-19" }), block("1.9.0", { start: "2027-01-05" }), block("2.0.0"), block("1.10.0", { start: "2027-01-05" }), block("")];
  expect(inOrder(stored).map(({ id }) => id)).toEqual(["2.0.0", "", "1.10.0", "1.9.0", "1.0.0"]);
  // The stored order is left alone.
  expect(stored[0].id).toBe("1.0.0");
});

test("a stored version becomes what the page shows", () => {
  const stored = block(" 1.1.0 ", {
    start: "2026-12-28",
    text: { en: { title: " 1.1.0 ", subtitle: " A safer site. " } },
    blocks: [block("Resume", { kind: "fixed", text: { en: { title: "Resume", body: " It fills. " } } }), block("Homepage", { kind: "improved" }), block("Menu")],
  });
  expect(versionOf(stored)).toEqual({
    id: " 1.1.0 ",
    number: "1.1.0",
    date: "2026-12-28",
    summary: "A safer site.",
    changes: [
      { id: "Resume", kind: "fixed", title: "Resume", text: "It fills." },
      { id: "Homepage", kind: "changed", title: "Homepage", text: undefined },
      { id: "Menu", kind: "changed", title: "Menu", text: undefined },
    ],
  });
  // Without a whole date it has none: only Admin's preview shows it.
  expect(versionOf(block("1.2.0", { start: "2026-12" })).date).toBe("");
});

test("versions stand under the year they came out in", () => {
  const years = byYear([version("1.2.0", "2027-01-05"), version("1.1.0", "2027-01-02"), version("1.0.0", "2026-12-19")]);
  expect(years.map(({ year, versions }) => [year, versions.map(({ number }) => number)])).toEqual([["2027", ["1.2.0", "1.1.0"]], ["2026", ["1.0.0"]]]);
  expect(byYear([])).toEqual([]);
});

test("the page numbers offer the first, the last and the ones around the open page", () => {
  expect(pagesAround(1, 1)).toEqual([1]);
  expect(pagesAround(1, 3)).toEqual([1, 2, 3]);
  expect(pagesAround(1, 29)).toEqual([1, 2, null, 29]);
  expect(pagesAround(15, 29)).toEqual([1, null, 14, 15, 16, null, 29]);
  // A gap of one page shows that page instead of dots.
  expect(pagesAround(3, 5)).toEqual([1, 2, 3, 4, 5]);
  expect(pagesAround(4, 29)).toEqual([1, 2, 3, 4, 5, null, 29]);
  expect(pagesAround(29, 29)).toEqual([1, null, 28, 29]);
});
