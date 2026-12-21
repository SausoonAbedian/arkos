import { adminBlob, adminFetch } from "./admin-api";
import { todayIn } from "./visits";

export type By = "daily" | "you" | "beforeRestore";

export type Backup = { name: string; madeAt: string; by: By; version: string; photos: number; size: number };

export type Failed = { at: string; by: By; reason: string };

/** How the last restore since the server started went. Without `ok`, nothing was changed. */
export type Outcome = { ok: boolean; madeAt: string | null; logEntriesAdded: number; problem: string | null; at: string };

/** What the API sends for the Backups tab. */
export type Backups = {
  key: { set: boolean; since: string | null };
  backups: Backup[];
  failed: Failed[];
  working: "backup" | "restore" | null;
  lastRestore: Outcome | null;
  keptDays: number;
  pieceBytes: number;
  mostBytes: number;
};

/** What the server found in an unlocked backup before anything is replaced. */
export type Summary = { madeAt: string; version: string; older: boolean; rows: number; photos: number };

export const BY_NAMES: Record<By, string> = { daily: "Daily", you: "You", beforeRestore: "Before a restore" };

/** A good backup or a failed try, as one line of the list. */
export type Row = { at: string; by: By } & ({ backup: Backup; reason?: undefined } | { backup?: undefined; reason: string });

/** Good and failed ones in one list, newest first. */
export function rows({ backups, failed }: Pick<Backups, "backups" | "failed">): Row[] {
  const all: Row[] = [...backups.map((backup) => ({ at: backup.madeAt, by: backup.by, backup })), ...failed.map(({ at, by, reason }) => ({ at, by, reason }))];
  return all.sort((a, b) => b.at.localeCompare(a.at));
}

/** "21 Dec 2026, 04:00", on the device's clock unless a time zone is named. */
export function shownMoment(at: string | Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(new Date(at));
}

const clock = (at: Date, timeZone: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at);

const DAY = 24 * 60 * 60 * 1000;

/** "today, 04:00", "yesterday, 04:00", "tomorrow, 04:00", or the whole date for any other day. */
export function nearMoment(at: string | Date, timeZone: string, now = new Date()): string {
  const [time, day] = [new Date(at), todayIn(timeZone, new Date(at))];
  const word = day === todayIn(timeZone, now) ? "today" : day === todayIn(timeZone, new Date(now.getTime() - DAY)) ? "yesterday" : day === todayIn(timeZone, new Date(now.getTime() + DAY)) ? "tomorrow" : undefined;
  return word ? `${word}, ${clock(time, timeZone)}` : shownMoment(time, timeZone);
}

/** The daily backup is made when the day begins in UTC, which is 04:00 in Yerevan. This is the next such moment. */
export function nextDaily(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

/** "4.1 MB". Under one megabyte in whole kilobytes, and never "0 KB" for a file that holds something. */
export function shownSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The two lines on top of the tab: how the backups stand, and what comes next. */
export function standing(state: Backups, timeZone: string, now = new Date()): { headline: string; bad: boolean; next: string } {
  const [good, list] = [state.backups[0], rows(state)];
  const daily = `${nearMoment(nextDaily(now), timeZone, now).replace(", ", " at ")}`;
  const kept = `One is made every day and kept for ${state.keptDays} days.`;
  if (state.working === "restore") return { headline: "Replacing the site's content…", bad: false, next: "This page shows when it is done." };
  if (state.working === "backup") return { headline: "Making a backup…", bad: false, next: kept };
  if (list.length === 0) return { headline: "No backup yet", bad: false, next: `The first one is made ${daily}, or press Back up now.` };
  if (list[0].reason !== undefined) {
    const which = todayIn(timeZone, new Date(list[0].at)) === todayIn(timeZone, now) ? "Today's" : "The last";
    const last = good ? `The last good one is of ${shownMoment(good.madeAt, timeZone)}.` : "There is no good backup yet.";
    return { headline: `${which} backup failed`, bad: true, next: `${last} The next try is ${daily}, or press Back up now.` };
  }
  return { headline: `Last good backup: ${nearMoment(good.madeAt, timeZone, now)}`, bad: false, next: kept };
}

/** A restore that ended longer ago than this is no news any more; the log keeps it. */
const NEWS_FOR = 60 * 60 * 1000;

/** What to say about the last restore, while it is still news. */
export function restoreNews(outcome: Outcome | null, timeZone: string, now = new Date()): { ok: boolean; text: string } | undefined {
  if (!outcome || now.getTime() - new Date(outcome.at).getTime() > NEWS_FOR) return undefined;
  if (!outcome.ok) return { ok: false, text: `The restore failed: ${outcome.problem ?? "an error stopped it"}. Nothing was changed.` };
  const added = outcome.logEntriesAdded === 1 ? "1 log entry was added" : `${outcome.logEntriesAdded.toLocaleString("en")} log entries were added`;
  const of = outcome.madeAt ? ` with the backup of ${shownMoment(outcome.madeAt, timeZone)}` : "";
  return { ok: true, text: `The site's content was replaced${of}. ${added}. The site as it was before is in the list as "Before a restore".` };
}

/** A whole backup key: its fixed start and 58 more letters and digits. Says nothing about whether it opens anything. */
export const isWholeKey = (text: string) => /^AGE-SECRET-KEY-PQ-1[A-Z0-9]{58}$/i.test(text.trim());

export class WrongKey extends Error {}

/** Makes a new backup key in this browser. The key opens backups; the lock is the half the server gets, which can only lock. */
export async function makeKey(): Promise<{ key: string; lock: string }> {
  const age = await import("age-encryption");
  const key = await age.generateIdentity();
  return { key, lock: await age.identityToRecipient(key) };
}

/** Whether a file is a locked backup, an opened one (a zip), or neither, by how it starts. */
export async function kindOf(file: Blob): Promise<"locked" | "opened" | "unknown"> {
  const start = new Uint8Array(await file.slice(0, 21).arrayBuffer());
  if (new TextDecoder().decode(start) === "age-encryption.org/v1") return "locked";
  return start[0] === 0x50 && start[1] === 0x4b && start[2] === 3 && start[3] === 4 ? "opened" : "unknown";
}

/** Opens a locked backup with the key, here in the browser. The key goes nowhere. Throws {@link WrongKey} when it doesn't fit. */
export async function open(locked: Blob, key: string): Promise<Blob> {
  const age = await import("age-encryption");
  try {
    const opener = new age.Decrypter();
    opener.addIdentity(key.trim().toUpperCase());
    // A wrong key shows at the file's head, a damaged file while it is read.
    return await new Response(await opener.decrypt(locked.stream() as ReadableStream<Uint8Array>), { headers: { "Content-Type": "application/zip" } }).blob();
  } catch {
    throw new WrongKey();
  }
}

export const lockedFile = (name: string) => adminBlob(`/backups/files/${encodeURIComponent(name)}`);

/** Sends an opened backup to the server in pieces, and returns what the server calls it. */
export async function upload(zip: Blob, pieceBytes: number, progress: (share: number) => void): Promise<string> {
  const { id } = await adminFetch<{ id: string }>("/backups/restore", { method: "POST" });
  for (let piece = 0; piece * pieceBytes < zip.size; piece++) {
    await adminFetch(`/backups/restore/${id}/${piece}`, { method: "PUT", body: zip.slice(piece * pieceBytes, (piece + 1) * pieceBytes) });
    progress(Math.min(1, ((piece + 1) * pieceBytes) / zip.size));
  }
  return id;
}

export const check = (id: string) => adminFetch<Summary>(`/backups/restore/${id}/check`, { method: "POST" });

export const replace = (id: string, code: string, fromList: boolean) => adminFetch(`/backups/restore/${id}/replace`, { json: { code, fromList } });
