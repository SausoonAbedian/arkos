import { expect, test } from "vitest";
import { CHANGELOG } from "@/content/changelog";
import { byYear, formatDay, pageOf, pagesAround, type Version } from "./changelog";

const version = (number: string, date = "2026-12-19"): Version => ({ number, date, summary: "", changes: [] });

test("the site's own changelog is in order, and every version is complete", () => {
  const numbers = CHANGELOG.map(({ number }) => number.split(".").map(Number));
  for (const { number, date, summary, changes } of CHANGELOG) {
    expect(number).toMatch(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
    // A day that exists. "2026-02-30" would become another one.
    expect(new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10), number).toBe(date);
    expect(summary.trim()).toBe(summary);
    expect(changes.length, number).toBeGreaterThan(0);
    for (const words of [summary, ...changes.flatMap(([, about, text]) => [about, text])]) expect(words.trim() && words, number).toBe(words.trim());
    // Two of one name can't be told apart on the page.
    expect(new Set(changes.map(([, about]) => about)).size, number).toBe(changes.length);
  }
  for (let i = 1; i < CHANGELOG.length; i++) {
    const [newer, older] = [numbers[i - 1], numbers[i]];
    const at = newer.findIndex((part, j) => part !== older[j]);
    expect(newer[at], CHANGELOG[i].number).toBeGreaterThan(older[at]);
    expect(CHANGELOG[i - 1].date >= CHANGELOG[i].date, CHANGELOG[i].number).toBe(true);
  }
});

test("ten versions make a page, and past the last page there is none", () => {
  const all = Array.from({ length: 23 }, (_, i) => version(`1.${23 - i}.0`));
  expect(pageOf(all, 1)).toMatchObject({ page: 1, pages: 3 });
  expect(pageOf(all, 1)!.versions.map(({ number }) => number)).toEqual(Array.from({ length: 10 }, (_, i) => `1.${23 - i}.0`));
  expect(pageOf(all, 3)!.versions.map(({ number }) => number)).toEqual(["1.3.0", "1.2.0", "1.1.0"]);
  expect([0, -1, 4].map((page) => pageOf(all, page))).toEqual([null, null, null]);
  expect(pageOf([], 1)).toBeNull();
});

test("a day reads as people write it", () => {
  expect(formatDay("2026-12-19")).toBe("19 December 2026");
  expect(formatDay("2027-01-05")).toBe("5 January 2027");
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
