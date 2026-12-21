import { expect, test } from "vitest";
import { exportPath, fieldValue, instant, lastDays, logsPath, problemWith, shownTime } from "./logs";

test("a ready range counts back from now, to the second, and Everything has no start", () => {
  const now = new Date(2026, 11, 21, 15, 10, 7);
  expect(lastDays(1, now)).toEqual({ from: "2026-12-20T15:10:07", to: "2026-12-21T15:10:07" });
  expect(lastDays(7, now)).toEqual({ from: "2026-12-14T15:10:07", to: "2026-12-21T15:10:07" });
  expect(lastDays(null, now)).toEqual({ from: null, to: "2026-12-21T15:10:07" });
});

test("a field's value is read on the device's clock and sent as the same moment everywhere", () => {
  const typed = "2026-12-21T15:10:07";
  expect(instant(typed)).toBe(new Date(2026, 11, 21, 15, 10, 7).toISOString());
  expect(fieldValue(new Date(instant(typed)!))).toBe(typed);
  // Browsers leave the seconds out when they are zero.
  expect(instant("2026-12-21T15:10")).toBe(new Date(2026, 11, 21, 15, 10, 0).toISOString());
  expect(instant("")).toBeNull();
});

test("a range can't end before it starts, and a half-typed field isn't asked for", () => {
  expect(problemWith({ from: "2026-12-14T15:10:07", to: "2026-12-21T15:10:07" })).toBeUndefined();
  expect(problemWith({ from: "2026-12-21T15:10:07", to: "2026-12-21T15:10:07" })).toBeUndefined();
  expect(problemWith({ from: null, to: "2026-12-21T15:10:07" })).toBeUndefined();
  expect(problemWith({ from: "2026-12-21T15:10:08", to: "2026-12-21T15:10:07" })).toBe("From is later than To.");
  expect(problemWith({ from: "", to: "2026-12-21T15:10:07" })).toBe("Fill in the whole date and time.");
  expect(problemWith({ from: null, to: "" })).toBe("Fill in the whole date and time.");
});

test("the addresses carry both ends as moments, and the file's time zone", () => {
  const range = { from: "2026-12-14T15:10:07", to: "2026-12-21T15:10:07" };
  const [from, to] = [encodeURIComponent(instant(range.from)!), encodeURIComponent(instant(range.to)!)];
  expect(logsPath(range)).toBe(`/logs?to=${to}&from=${from}`);
  expect(logsPath(range, 50)).toBe(`/logs?to=${to}&from=${from}&skip=50`);
  expect(logsPath({ from: null, to: range.to })).toBe(`/logs?to=${to}`);
  expect(exportPath(range, "Asia/Yerevan")).toBe(`/logs/export?to=${to}&from=${from}&zone=Asia%2FYerevan`);
});

test("a time shows with its seconds, on the clock of the time zone", () => {
  expect(shownTime("2026-12-21T11:02:48Z", "Asia/Yerevan")).toBe("21 Dec 2026, 15:02:48");
  expect(shownTime("2026-12-20T20:00:05Z", "Asia/Yerevan")).toBe("21 Dec 2026, 00:00:05");
  expect(shownTime("2026-07-01T12:00:00Z", "Europe/Berlin")).toBe("1 Jul 2026, 14:00:00");
});
