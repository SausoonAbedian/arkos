import { expect, test } from "vitest";
import { backupText, byDay, exportPath, fieldValue, instant, lastDays, logsPath, problemWith, shownClock, shownTime, type Entry } from "./logs";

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

test("entries stand under their day, on the clock of the time zone", () => {
  const entry = (id: string, at: string): Entry => ({ id, at, level: "info", area: "Trackers", event: "Refreshed", details: "" });
  const entries = [entry("d", "2026-12-21T20:30:00Z"), entry("c", "2026-12-21T19:30:00Z"), entry("b", "2026-12-21T05:00:00Z"), entry("a", "2026-12-19T05:00:00Z")];
  const days = byDay(entries, "Asia/Yerevan", new Date("2026-12-22T10:00:00Z"));
  // Half past eight in the evening in UTC is already the next day in Yerevan.
  expect(days.map(({ day, entries }) => [day, entries.map(({ id }) => id).join("")])).toEqual([["Today", "d"], ["Yesterday", "cb"], ["19 Dec 2026", "a"]]);
  expect(byDay([], "Asia/Yerevan")).toEqual([]);
  expect(shownClock(entries[0].at, "Asia/Yerevan")).toBe("00:30");
});

test("the line about backups says when the last good one was made, and what is wrong when there is none", () => {
  const now = new Date("2026-12-24T09:00:00Z");
  const made = (at: string) => ({ at, details: "arkos-2026-12-24-000007.zip, 25 KB" });
  const failed = { at: "2026-12-24T00:01:00Z", details: "the backup storage could not be reached" };
  const text = (state: Parameters<typeof backupText>[0]) => backupText(state, "Asia/Yerevan", now);
  expect(text({ made: made("2026-12-24T00:00:07Z"), failed: null, needsLook: false })).toEqual(["Last backup: today, 04:00", "arkos-2026-12-24-000007.zip, 25 KB"]);
  // Yesterday's is still a good one while today's is being made.
  expect(text({ made: made("2026-12-23T00:00:07Z"), failed: null, needsLook: false })[0]).toBe("Last backup: yesterday, 04:00");
  expect(text({ made: made("2026-12-22T00:00:07Z"), failed, needsLook: true })).toEqual([
    "No backup since 22 Dec 2026, 04:00",
    "The last try failed: the backup storage could not be reached. It is tried again every hour.",
  ]);
  expect(text({ made: null, failed, needsLook: true })[0]).toBe("No backup yet");
  expect(text({ made: made("2026-12-20T00:00:07Z"), failed: null, needsLook: true })[1]).toMatch(/^The site hasn't tried for two days\./);
  expect(text({ made: null, failed: null, needsLook: false })).toEqual(["No backup yet", "The first one is made a few minutes after the site starts."]);
});
