import { expect, test } from "vitest";
import {
  axisLabels, azureSaid, chartPath, dayOf, exportPath, hintText, indexOf, lastOf, lengthText, linePath, logsNearPath, minutesPath, minuteText, momentOf, pointText, rangeText, shown,
  timeOf, topOf, unmeasured, utcOffset, valueOf, waitText, within, type AppNumbers, type Point,
} from "./performance";

const app = (numbers: Partial<AppNumbers> = {}): AppNumbers => ({ requests: 0, notFound: null, failed: 0, answerTime: null, processor: 2, memory: 40, ...numbers });
const at = (minute: number) => new Date(Date.UTC(2026, 11, 21, 10, minute)).toISOString();
const point = (minute: number, parts: Partial<Point> = {}): Point => ({ at: at(minute), busiest: at(minute), website: app(), api: app(), database: { processor: 6, memory: 47, credits: 300 }, ...parts });
const HOUR = 3_600_000;

test("a number shows as people read it, a dash where it wasn't measured, and nothing where the part has no such number", () => {
  const busy = point(32, { website: app({ requests: 412, notFound: 21, failed: 24, answerTime: 2356, processor: 97.6, memory: 60.4 }), api: null });
  expect(shown("requests", valueOf(busy, "website", "requests"))).toBe("412");
  expect(shown("answerTime", valueOf(busy, "website", "answerTime"))).toBe("2,356 ms");
  expect(shown("processor", valueOf(busy, "website", "processor"))).toBe("98%");
  expect(shown("memory", valueOf(busy, "database", "memory"))).toBe("47%");
  // The API wasn't measured in this minute, and a quiet minute has no answer time.
  expect(shown("requests", valueOf(busy, "api", "requests"))).toBe("–");
  expect(shown("answerTime", valueOf(point(1), "website", "answerTime"))).toBe("–");
  // Requests never reach the database directly.
  expect(shown("requests", valueOf(busy, "database", "requests"))).toBe("");
  expect(unmeasured(busy)).toBe(false);
  expect(unmeasured(point(1, { website: null, api: null, database: null }))).toBe(true);
});

test("a chart's top line is 100% for a share unless it was passed, and a round number above the highest point otherwise", () => {
  const points = [point(1), point(2, { website: app({ requests: 412, processor: 98 }), api: app({ requests: 290, processor: 131 }) })];
  expect(topOf(points, ["website", "api"], "requests")).toBe(500);
  expect(topOf(points, ["api"], "requests")).toBe(300);
  expect(topOf([point(1)], ["website", "api"], "failed")).toBe(4);
  expect(topOf(points, ["website", "database"], "processor")).toBe(100);
  expect(topOf(points, ["website", "api", "database"], "processor")).toBe(200);
});

test("a line stops where its part wasn't measured and starts again after it: a gap, never a zero", () => {
  const points = [point(0, { website: app({ requests: 10 }) }), point(1, { website: app({ requests: 20 }) }), point(2, { website: null }), point(3, { website: app({ requests: 40 }) })];
  // Four points across 400: their middles are at 50, 150, 250 and 350. Of a height of 100 with the top at 40, 10 is a quarter up.
  expect(linePath(points, "website", "requests", 40, 400, 100)).toBe("M50.0 75.0L150.0 50.0M350.0 0.0");
  // The other parts aren't touched by the website's gap.
  expect(linePath(points, "api", "requests", 40, 400, 100)).toBe("M50.0 100.0L150.0 100.0L250.0 100.0L350.0 100.0");
  // A value above the top line is drawn at the top line.
  expect(linePath(points, "website", "requests", 20, 400, 100)).toBe("M50.0 50.0L150.0 0.0M350.0 0.0");
});

test("an answer time stands up from the bottom line where something was answered, and isn't drawn through quiet minutes", () => {
  const points = [point(0), point(1, { website: app({ requests: 3, answerTime: 50 }) }), point(2, { website: app({ requests: 1, answerTime: 100 }) }), point(3), point(4), point(5, { website: app({ requests: 2, answerTime: 25 }) })];
  expect(linePath(points, "website", "answerTime", 100, 600, 100)).toBe("M150.0 100L150.0 50.0L250.0 0.0L250.0 100M550.0 100L550.0 75.0L550.0 100");
  expect(linePath(points, "api", "answerTime", 100, 600, 100)).toBe("");
});

test("a moment is found in its point, also when a point is longer than a minute", () => {
  const chart = { from: at(0), minutes: 15, points: [point(0), point(15), point(30)] };
  expect(indexOf(chart, Date.parse(at(0)))).toBe(0);
  expect(indexOf(chart, Date.parse(at(29)))).toBe(1);
  expect(indexOf(chart, Date.parse(at(44)))).toBe(2);
  expect(indexOf(chart, Date.parse(at(45)))).toBe(-1);
  expect(indexOf(chart, Date.parse(at(0)) - 1)).toBe(-1);
});

test("the page says how long a point is, how long reading takes, and what Azure answered", () => {
  expect([1, 5, 60, 360, 1440].map(lengthText)).toEqual(["1 minute", "5 minutes", "1 hour", "6 hours", "1 day"]);
  expect(hintText(1)).toBe("Every minute is one point. Click a minute to see it in full.");
  expect(hintText(360)).toBe("One point is the highest minute of 6 hours. Drag across a chart to look closer.");
  expect(waitText(lastOf(6 * HOUR))).toBe("Reading from Azure…");
  expect(waitText(lastOf(30 * 24 * HOUR))).toContain("a few seconds");
  expect(waitText(lastOf(93 * 24 * HOUR))).toContain("up to half a minute");
  expect(azureSaid("too many requests")).toBe("Azure answered: too many requests.");
  expect(azureSaid("nothing")).toBe("Azure didn't answer.");
});

test("times show on the clock of the time zone, with both days only when the range covers more than one", () => {
  const zone = "Asia/Yerevan";
  const [from, to] = [Date.UTC(2026, 11, 21, 5, 10), Date.UTC(2026, 11, 21, 11, 10)];
  expect(minuteText(at(32), zone)).toBe("21 Dec, 14:32");
  expect(rangeText({ from, to }, zone)).toBe("21 Dec 2026, 09:10 – 15:10");
  // Up to midnight is still that one day.
  expect(rangeText({ from, to: Date.UTC(2026, 11, 21, 20, 0) }, zone)).toBe("21 Dec 2026, 09:10 – 00:00");
  expect(rangeText({ from: Date.UTC(2026, 8, 19, 11, 10), to }, zone)).toBe("19 Sept, 15:10 – 21 Dec 2026, 15:10");
  expect(pointText(at(32), 1, zone)).toBe("21 Dec, 14:32");
  expect(pointText(at(30), 15, zone)).toBe("21 Dec, 14:30 – 14:45");
  expect(axisLabels({ from, to }, zone)).toEqual(["09:10", "10:40", "12:10", "13:40", "15:10"]);
  expect(axisLabels({ from: to - 93 * 24 * HOUR, to }, zone)).toEqual(["19 Sept", "12 Oct", "5 Nov", "28 Nov", "21 Dec"]);
  expect(utcOffset(new Date(to))).toMatch(/^UTC[+-]\d\d:\d\d$/);
});

test("a day and a time on the device's clock are one moment, and back", () => {
  const moment = momentOf("2026-12-21", "14:32");
  expect(moment).toBe(new Date(2026, 11, 21, 14, 32).getTime());
  expect([dayOf(moment), timeOf(moment)]).toEqual(["2026-12-21", "14:32"]);
  expect(momentOf("2026-12-21")).toBe(new Date(2026, 11, 21).getTime());
  // The moment before midnight still belongs to its day.
  expect(dayOf(momentOf("2026-12-22") - 1)).toBe("2026-12-21");
});

test("a range stays inside what Azure has, is at least ten minutes long, and a ready one ends now", () => {
  const now = Date.UTC(2026, 11, 21, 11, 10);
  const oldest = now - 93 * 24 * HOUR;
  expect(within({ from: now - HOUR, to: now + HOUR }, oldest, now)).toEqual({ from: now - HOUR, to: now });
  expect(within({ from: oldest - HOUR, to: now }, oldest, now)).toEqual({ from: oldest, to: now });
  expect(within({ from: now - 60_000, to: now }, oldest, now)).toEqual({ from: now - 600_000, to: now });
  // From after To, as the two time fields can be set.
  expect(within({ from: now, to: now - HOUR }, oldest, now)).toEqual({ from: now - HOUR - 600_000, to: now - HOUR });
  expect(lastOf(6 * HOUR, now)).toEqual({ from: now - 6 * HOUR, to: now, last: 6 * HOUR });
});

test("the addresses carry both ends as moments, the file's time zone, and the log five minutes around a minute", () => {
  const [from, to] = [Date.UTC(2026, 11, 21, 5, 10), Date.UTC(2026, 11, 21, 11, 10)];
  const ends = "from=2026-12-21T05%3A10%3A00.000Z&to=2026-12-21T11%3A10%3A00.000Z";
  expect(chartPath({ from, to })).toBe(`/performance?${ends}`);
  expect(minutesPath(from, to)).toBe(`/performance/minutes?${ends}`);
  expect(exportPath({ from, to }, "Asia/Yerevan")).toBe(`/performance/export?${ends}&zone=Asia%2FYerevan`);
  // The log's end is the last second it includes.
  expect(logsNearPath(Date.UTC(2026, 11, 21, 10, 32))).toBe("/logs?from=2026-12-21T10%3A27%3A00.000Z&to=2026-12-21T10%3A37%3A59.000Z");
});
