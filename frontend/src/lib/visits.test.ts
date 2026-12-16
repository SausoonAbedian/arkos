import { expect, test } from "vitest";
import { countryName, dayFromToday, niceTop, toBars } from "./visits";

const days = (count: number) => Array.from({ length: count }, (_, i) => ({ day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), count: 1 }));

test("a short range has a bar per day, a long one a bar per month", () => {
  expect(toBars(days(3)).map(({ label }) => label)).toEqual(["1 Jan 2026", "2 Jan 2026", "3 Jan 2026"]);
  expect(toBars(days(120)).slice(0, 2)).toEqual([{ label: "January 2026", count: 31 }, { label: "February 2026", count: 28 }]);
});

test("the top of the chart is a round number that fits", () => {
  expect([0, 4, 7, 18, 41, 99, 100, 230].map(niceTop)).toEqual([4, 4, 8, 20, 50, 100, 100, 300]);
});

test("ranges count back from today in UTC", () => {
  const now = new Date("2026-03-01T23:30:00Z");
  expect(dayFromToday(0, now)).toBe("2026-03-01");
  expect(dayFromToday(-1, now)).toBe("2026-02-28");
});

test("countries have names", () => {
  expect([countryName("AM"), countryName("ZZ")]).toEqual(["Armenia", "Unknown"]);
});
