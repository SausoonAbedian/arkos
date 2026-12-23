import { expect, test } from "vitest";
import {
  addMonths, barLabel, change, COUNTRY_COLORS, countryColors, countryName, exportPath, isRange, listCounts, monthDays, niceTop, passes, percent, presets, rangeText, todayIn, toStacks,
  visitsPath, type Ticks, type VisitRow,
} from "./visits";

const none: Ticks = { country: new Set(), what: new Set(), device: new Set() };
const row = (at: string | null, what: string, country: string, device: string, count: number): VisitRow => ({ at, what, country, device, count });
const rows = [row("2026-12-21T09:00", "/", "AM", "Desktop", 5), row("2026-12-21T09:00", "/resume", "DE", "Phone", 2), row("2026-12-21T14:00", "/", "ZZ", "Desktop", 1), row(null, "/", "AM", "Phone", 4)];

test("today is the day on the device's clock, wherever that is", () => {
  expect(todayIn("Asia/Yerevan", new Date("2026-12-20T19:59:00Z"))).toBe("2026-12-20");
  expect(todayIn("Asia/Yerevan", new Date("2026-12-20T20:00:00Z"))).toBe("2026-12-21");
  expect(todayIn("America/Los_Angeles", new Date("2026-12-20T20:00:00Z"))).toBe("2026-12-20");
  expect(todayIn("UTC", new Date("2026-12-20T23:59:00Z"))).toBe("2026-12-20");
});

test("the ready periods count back from today", () => {
  const ranges = Object.fromEntries(presets("2026-03-01").map(({ label, range }) => [label, `${range.from} ${range.fromHour} to ${range.to} ${range.toHour}`]));
  expect(ranges).toEqual({
    Today: "2026-03-01 0 to 2026-03-01 24",
    "30 days": "2026-01-31 0 to 2026-03-01 24",
    "90 days": "2025-12-02 0 to 2026-03-01 24",
    "This month": "2026-03-01 0 to 2026-03-01 24",
    "Last month": "2026-02-01 0 to 2026-02-28 24",
    "12 months": "2025-03-02 0 to 2026-03-01 24",
  });
});

test("a range says its days, and its hours only when they aren't the whole day", () => {
  expect(rangeText({ from: "2026-12-21", fromHour: 0, to: "2026-12-21", toHour: 24 })).toBe("21 Dec 2026");
  expect(rangeText({ from: "2026-11-22", fromHour: 0, to: "2026-12-21", toHour: 24 })).toBe("22 Nov – 21 Dec 2026");
  expect(rangeText({ from: "2026-12-20", fromHour: 9, to: "2026-12-21", toHour: 18 })).toBe("20 Dec, 09:00 – 21 Dec 2026, 18:00");
  expect(rangeText({ from: "2025-12-22", fromHour: 0, to: "2026-12-21", toHour: 24 })).toBe("22 Dec 2025 – 21 Dec 2026");
  expect([{ from: "2026-12-21", fromHour: 9, to: "2026-12-21", toHour: 9 }, { from: "2026-12-21", fromHour: 9, to: "2026-12-21", toHour: 10 }].map(isRange)).toEqual([false, true]);
});

test("a month starts on its weekday, Monday first", () => {
  expect(monthDays("2026-12")).toMatchObject({ lead: 1 });
  expect(monthDays("2026-02").days).toHaveLength(28);
  expect(monthDays("2026-11").lead).toBe(6);
  expect([addMonths("2026-12", 1), addMonths("2026-01", -1)]).toEqual(["2027-01", "2025-12"]);
});

test("bars are named by what they are", () => {
  expect([barLabel("hour", "2026-12-21T14:30"), barLabel("day", "2026-12-21"), barLabel("month", "2026-12"), barLabel("hourOfDay", "14:00")]).toEqual(["21 Dec, 14:30", "21 Dec 2026", "Dec 2026", "14:00"]);
});

test("a country keeps its color whatever is shown, Unknown is grey, and the colors start again after the last", () => {
  const colorOf = countryColors(["AM", "ZZ", "DE", ...Array.from({ length: 23 }, (_, i) => `C${i}`)]);
  expect([colorOf("AM"), colorOf("DE"), colorOf("ZZ"), colorOf("C22")]).toEqual([COUNTRY_COLORS[0], COUNTRY_COLORS[1], "#6b6862", COUNTRY_COLORS[0]]);
});

test("ticks narrow the counts, but never the list they are in", () => {
  const ticks: Ticks = { ...none, country: new Set(["AM"]) };
  expect(rows.filter((one) => passes(one, ticks)).map(({ count }) => count)).toEqual([5, 4]);
  // Germany and Unknown stay to be ticked; Unknown comes last however large.
  expect(listCounts(rows, ticks, "country")).toEqual([{ name: "AM", count: 9 }, { name: "DE", count: 2 }, { name: "ZZ", count: 1 }]);
  expect(listCounts(rows, ticks, "what")).toEqual([{ name: "/", count: 9 }]);
  // A ticked line stays at nothing, and so does a line that is always shown.
  expect(listCounts(rows, { ...none, device: new Set(["Tablet"]) }, "device", ["Desktop"])).toEqual([{ name: "Desktop", count: 6 }, { name: "Phone", count: 6 }, { name: "Tablet", count: 0 }]);
});

test("each bar is split by country in the order of the colors, and counts without an hour are in no bar", () => {
  const stacks = toStacks({ unit: "hour", bars: ["2026-12-21T09:00", "2026-12-21T10:00", "2026-12-21T14:00"], countries: ["DE", "ZZ", "AM"] }, rows);
  expect(stacks).toEqual([
    { key: "2026-12-21T09:00", label: "21 Dec, 09:00", total: 7, parts: [{ name: "DE", count: 2 }, { name: "AM", count: 5 }] },
    { key: "2026-12-21T10:00", label: "21 Dec, 10:00", total: 0, parts: [] },
    { key: "2026-12-21T14:00", label: "21 Dec, 14:00", total: 1, parts: [{ name: "ZZ", count: 1 }] },
  ]);
});

test("the top of the chart is a round number that fits", () => {
  expect([0, 4, 7, 18, 41, 99, 100, 230].map(niceTop)).toEqual([4, 4, 8, 20, 50, 100, 100, 300]);
});

test("shares and changes are short", () => {
  expect([percent(1, 3), percent(1, 500), percent(0, 500), percent(0, 0)]).toEqual(["33%", "<1%", "0%", "0%"]);
  expect([change(120, 100), change(88, 100), change(5, 0)]).toEqual(["▲ +20%", "▼ −12%", undefined]);
});

test("a change that rounds to zero has no arrow and no sign", () => {
  // A small rise, a small drop, and no change.
  expect([change(1004, 1000), change(996, 1000), change(100, 100)]).toEqual(["0%", "0%", "0%"]);
  expect([change(1006, 1000), change(994, 1000)]).toEqual(["▲ +1%", "▼ −1%"]);
});

test("the counts and the file are asked for with the range and what is ticked", () => {
  const range = { from: "2026-12-20", fromHour: 9, to: "2026-12-21", toHour: 24 };
  const asked = "from=2026-12-20&fromHour=9&to=2026-12-21&toHour=24&zone=Asia%2FYerevan";
  expect(visitsPath(range, "Asia/Yerevan", false, false)).toBe(`/visits?${asked}`);
  expect(visitsPath(range, "Asia/Yerevan", true, true)).toBe(`/visits?${asked}&downloads=true&busiest=true`);
  expect(exportPath(range, "Asia/Yerevan", false, none)).toBe(`/visits/export?${asked}`);
  expect(exportPath(range, "Asia/Yerevan", false, { country: new Set(["AM", "DE"]), what: new Set(["/", "/resume"]), device: new Set(["Phone"]) })).toBe(
    `/visits/export?${asked}&countries=AM%2CDE&pages=%2F%2C%2Fresume&devices=Phone`,
  );
  expect(exportPath(range, "Asia/Yerevan", true, { ...none, what: new Set(["pdf"]) })).toBe(`/visits/export?${asked}&downloads=true&files=pdf`);
});

test("countries have names", () => {
  expect([countryName("AM"), countryName("ZZ")]).toEqual(["Armenia", "Unknown"]);
});
