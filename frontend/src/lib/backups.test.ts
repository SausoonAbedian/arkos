// @vitest-environment node
import { Encrypter } from "age-encryption";
import { expect, test } from "vitest";
import { isWholeKey, kindOf, makeKey, nearMoment, nextDaily, open, restoreNews, rows, shownMoment, shownSize, standing, WrongKey, type Backup, type Backups } from "./backups";

const YEREVAN = "Asia/Yerevan";
// 21 Dec 2026, 15:00 in Yerevan.
const NOW = new Date("2026-12-21T11:00:00Z");

const backup = (madeAt: string, by: Backup["by"] = "daily"): Backup => ({ name: `arkos-backup-${madeAt}.zip.age`, madeAt, by, version: "1.1.0", photos: 38, size: 4_300_000 });

const state = (changes: Partial<Backups> = {}): Backups => ({
  key: { set: true, since: "2026-12-01T10:00:00Z" },
  backups: [backup("2026-12-21T00:00:05Z"), backup("2026-12-20T17:17:00Z", "you"), backup("2026-12-20T00:00:04Z")],
  failed: [],
  working: null,
  lastRestore: null,
  keptDays: 30,
  pieceBytes: 8 * 1024 * 1024,
  mostBytes: 500 * 1024 * 1024,
  ...changes,
});

test("a moment shows on the clock of the device's time zone, and near days by their name", () => {
  expect(shownMoment("2026-12-21T00:00:05Z", YEREVAN)).toBe("21 Dec 2026, 04:00");
  expect(shownMoment("2026-12-21T00:00:05Z", "America/New_York")).toBe("20 Dec 2026, 19:00");
  expect(nearMoment("2026-12-21T00:00:05Z", YEREVAN, NOW)).toBe("today, 04:00");
  expect(nearMoment("2026-12-20T00:00:04Z", YEREVAN, NOW)).toBe("yesterday, 04:00");
  expect(nearMoment("2026-12-22T00:00:00Z", YEREVAN, NOW)).toBe("tomorrow, 04:00");
  expect(nearMoment("2026-12-18T00:00:00Z", YEREVAN, NOW)).toBe("18 Dec 2026, 04:00");
});

test("the daily backup comes when the day begins in UTC, which is 04:00 in Yerevan", () => {
  expect(nextDaily(NOW).toISOString()).toBe("2026-12-22T00:00:00.000Z");
  expect(nextDaily(new Date("2026-12-31T23:59:59Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
});

test("a size reads in the unit that fits it", () => {
  expect(shownSize(300)).toBe("1 KB");
  expect(shownSize(312_000)).toBe("305 KB");
  expect(shownSize(4_300_000)).toBe("4.1 MB");
  expect(shownSize(3 * 1024 ** 3)).toBe("3.0 GB");
});

test("good backups and failed tries stand in one list, newest first", () => {
  const list = rows(state({ failed: [{ at: "2026-12-20T12:00:00Z", by: "daily", reason: "the storage could not be reached" }] }));
  expect(list.map(({ at, reason }) => `${at} ${reason ?? "good"}`)).toEqual([
    "2026-12-21T00:00:05Z good",
    "2026-12-20T17:17:00Z good",
    "2026-12-20T12:00:00Z the storage could not be reached",
    "2026-12-20T00:00:04Z good",
  ]);
});

test("the top of the tab says how the backups stand", () => {
  expect(standing(state(), YEREVAN, NOW)).toEqual({ headline: "Last good backup: today, 04:00", bad: false, next: "One is made every day and kept for 30 days." });
  expect(standing(state({ backups: [] }), YEREVAN, NOW)).toEqual({ headline: "No backup yet", bad: false, next: "The first one is made tomorrow at 04:00, or press Back up now." });
  expect(standing(state({ working: "backup" }), YEREVAN, NOW).headline).toBe("Making a backup…");
  expect(standing(state({ working: "restore" }), YEREVAN, NOW).headline).toBe("Replacing the site's content…");

  const failedToday = state({ failed: [{ at: "2026-12-21T09:00:00Z", by: "you", reason: "the storage could not be reached" }] });
  expect(standing(failedToday, YEREVAN, NOW)).toEqual({
    headline: "Today's backup failed",
    bad: true,
    next: "The last good one is of 21 Dec 2026, 04:00. The next try is tomorrow at 04:00, or press Back up now.",
  });
  const neverGood = state({ backups: [], failed: [{ at: "2026-12-19T00:00:09Z", by: "daily", reason: "the storage could not be reached" }] });
  expect(standing(neverGood, YEREVAN, NOW)).toMatchObject({ headline: "The last backup failed", next: "There is no good backup yet. The next try is tomorrow at 04:00, or press Back up now." });
  // A failed try that a good backup came after is no longer the news.
  const goodSince = state({ failed: [{ at: "2026-12-20T00:10:00Z", by: "daily", reason: "the storage could not be reached" }] });
  expect(standing(goodSince, YEREVAN, NOW).bad).toBe(false);
});

test("the last restore is told while it is news, and a failed one says that nothing changed", () => {
  const done = { ok: true, madeAt: "2026-12-20T00:00:04Z", logEntriesAdded: 35, problem: null, at: "2026-12-21T10:30:00Z" };
  expect(restoreNews(done, YEREVAN, NOW)).toEqual({
    ok: true,
    text: 'The site\'s content was replaced with the backup of 20 Dec 2026, 04:00. 35 log entries were added. The site as it was before is in the list as "Before a restore".',
  });
  expect(restoreNews({ ...done, logEntriesAdded: 1 }, YEREVAN, NOW)?.text).toContain("1 log entry was added.");
  expect(restoreNews({ ...done, ok: false, problem: "the backup is newer than the site" }, YEREVAN, NOW)).toEqual({ ok: false, text: "The restore failed: the backup is newer than the site. Nothing was changed." });
  expect(restoreNews({ ...done, at: "2026-12-21T09:59:00Z" }, YEREVAN, NOW)).toBeUndefined();
  expect(restoreNews(null, YEREVAN, NOW)).toBeUndefined();
});

test("a backup key made here opens what was locked with its other half, and no other key does", async () => {
  const { key, lock } = await makeKey();
  expect(isWholeKey(key)).toBe(true);
  expect(isWholeKey(` ${key.toLowerCase()}\n`)).toBe(true);
  expect(isWholeKey(key.slice(0, -1))).toBe(false);
  expect(isWholeKey(lock)).toBe(false);
  expect(lock.startsWith("age1pq1")).toBe(true);

  const zip = new Uint8Array(200_000).map((_, index) => index % 251);
  zip.set([0x50, 0x4b, 3, 4]);
  const locker = new Encrypter();
  locker.addRecipient(lock);
  const locked = new Blob([(await locker.encrypt(zip)) as Uint8Array<ArrayBuffer>]);

  expect(await kindOf(locked)).toBe("locked");
  const opened = await open(locked, ` ${key.toLowerCase()} `);
  expect(await kindOf(opened)).toBe("opened");
  expect(new Uint8Array(await opened.arrayBuffer())).toEqual(zip);
  expect(await kindOf(new Blob(["hello"]))).toBe("unknown");

  await expect(open(locked, (await makeKey()).key)).rejects.toBeInstanceOf(WrongKey);
  await expect(open(locked, "not a key")).rejects.toBeInstanceOf(WrongKey);
  await expect(open(locked.slice(0, locked.size - 70_000), key)).rejects.toBeInstanceOf(WrongKey);
});
