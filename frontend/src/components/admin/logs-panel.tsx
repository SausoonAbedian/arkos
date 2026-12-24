"use client";

import { DatabaseBackup, Download, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { adminFetch, downloadFile } from "@/lib/admin-api";
import {
  backupText, byDay, exportPath, lastDays, LEVEL_NAMES, logsPath, NEARLY_FULL, problemWith, QUICK, shownClock, shownTime, type Entry, type LastBackup, type Logs, type Range,
} from "@/lib/logs";
import { deviceZone } from "@/lib/visits";
import { fieldStyle, QuietButton } from "./ui";

const START = QUICK[1];

/** `backup` is how the last one went, once that is known. */
export function LogsPanel({ backup }: { backup?: LastBackup }) {
  // Times are kept in UTC and shown on the clock of the device, wherever it is.
  const [zone] = useState(deviceZone);
  const [range, setRange] = useState<Range>(() => lastDays(START[1]));
  /** The ready range that was pressed, until one of the fields is changed. */
  const [quick, setQuick] = useState<string | undefined>(START[0]);
  /** What was loaded, with the range it belongs to, so an answer never shows under another range. */
  const [loaded, setLoaded] = useState<{ range: Range; logs: Logs; entries: Entry[] }>();
  const [problem, setProblem] = useState<string>();
  const [loadingMore, setLoadingMore] = useState(false);
  const wrong = problemWith(range);

  useEffect(() => {
    if (wrong) return;
    let current = true;
    adminFetch<Logs>(logsPath(range)).then(
      (logs) => {
        // An earlier, slower answer must not replace a newer one.
        if (!current) return;
        setLoaded({ range, logs, entries: logs.entries });
        setProblem(undefined);
      },
      () => current && setProblem("The log can't be loaded. Reload the page to try again."),
    );
    return () => {
      current = false;
    };
  }, [range, wrong]);

  const change = (end: "from" | "to") => (value: string) => {
    // An emptied field is one that is still being typed in.
    if (!value) return;
    setRange({ ...range, [end]: value });
    setQuick(undefined);
  };

  const shown = !wrong && loaded?.range === range ? loaded : undefined;

  const more = async () => {
    if (!shown) return;
    setLoadingMore(true);
    try {
      const next = await adminFetch<Logs>(logsPath(range, shown.entries.length));
      // One that came in meanwhile moves the rest down by one, so the same entry can arrive twice.
      const known = new Set(shown.entries.map(({ id }) => id));
      setLoaded((now) => (now?.range === range ? { ...now, entries: [...now.entries, ...next.entries.filter(({ id }) => !known.has(id))] } : now));
    } catch {
      setProblem("More entries couldn't be loaded. Try again.");
    } finally {
      setLoadingMore(false);
    }
  };

  const logs = loaded?.logs;
  const count = shown?.logs.count ?? 0;

  return (
    <div className="pb-24">
      {backup && <BackupLine backup={backup} />}
      {logs && logs.total >= logs.most * NEARLY_FULL && (
        <p role="status" className="mb-5 flex max-w-205 items-start gap-2.5 border border-gold/35 bg-amber/6 px-3.5 py-2.5 text-sm">
          <TriangleAlert aria-hidden size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber" />
          <span>
            The log is {Math.floor((logs.total / logs.most) * 100)}% full: {logs.total.toLocaleString("en")} of {logs.most.toLocaleString("en")} entries. When it is full, the oldest entries are removed, and one line says how many.
          </span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-5.5 gap-y-3">
        <div role="group" aria-label="Range" className="flex flex-wrap gap-1.5">
          {QUICK.map(([label, days]) => (
            <button
              key={label}
              type="button"
              aria-pressed={quick === label}
              onClick={() => {
                setRange(lastDays(days));
                setQuick(label);
              }}
              className="h-9 border border-gold/35 px-3.5 text-sm whitespace-nowrap outline-offset-2 transition-colors hover:border-gold aria-pressed:border-amber aria-pressed:bg-amber/10 aria-pressed:text-amber"
            >
              {label}
            </button>
          ))}
        </div>
        {/* The two fields stay together when the row gets too narrow for them beside the ready ranges. */}
        <div className="flex flex-wrap gap-x-4.5 gap-y-2">
          <Moment label="From" value={range.from} wrong={!!wrong} onChange={change("from")} />
          <Moment label="To" value={range.to} wrong={!!wrong} onChange={change("to")} />
        </div>
      </div>
      {wrong && <p role="alert" className="mt-2.5 text-sm text-red-300">{wrong}</p>}
      {problem && <p role="alert" className="mt-4 text-red-300">{problem}</p>}

      <div className="mt-5.5 mb-1 flex min-h-9.5 flex-wrap items-center gap-x-4 gap-y-2.5">
        <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-4">
          {shown ? (
            <>
              <span className="font-display text-[1.1875rem] font-medium">
                {count.toLocaleString("en")} {count === 1 ? "entry" : "entries"}
              </span>
              <span className="text-ash">
                {range.from === null ? "Everything up to " : `${shownTime(range.from)} to `}
                {shownTime(range.to)}
              </span>
            </>
          ) : (
            !wrong && !problem && <span role="status">Loading…</span>
          )}
        </p>
        <QuietButton
          disabled={count === 0}
          title="Every entry of this range, not only the ones shown"
          onClick={() => downloadFile(exportPath(range, zone)).catch(() => setProblem("The file couldn't be made. Try again."))}
          className="ml-auto inline-flex h-9.5 items-center gap-2 bg-board"
        >
          <Download aria-hidden size={16} />
          Download as CSV
        </QuietButton>
      </div>

      {shown &&
        (count === 0 ? (
          <p className="border-t border-gold/15 py-8.5 text-ash">No entries in this range.</p>
        ) : (
          <>
            <DayList entries={shown.entries} isAll={shown.entries.length >= count} />
            {/* A phone gets the list above. A window a little wider keeps the table and scrolls it sideways. */}
            <div className="max-sm:hidden max-[799px]:overflow-x-auto">
              <table className="w-full border-collapse text-[0.9375rem] tabular-nums max-[799px]:min-w-190">
                <caption className="sr-only">Log entries, newest first</caption>
                <thead>
                  <tr className="text-left text-[0.8125rem] text-ash *:pt-2.5 *:pr-4.5 *:pb-2 *:font-normal *:whitespace-nowrap *:last:pr-0">
                    {/* Wide enough for the longest word each can hold, so the columns stand still from one range to the next. */}
                    <th scope="col">Time</th>
                    <th scope="col" className="min-w-26.5">
                      Level
                    </th>
                    <th scope="col" className="min-w-24">
                      Area
                    </th>
                    <th scope="col" className="min-[1200px]:min-w-63">
                      Event
                    </th>
                    <th scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.entries.map((entry) => (
                    <tr key={entry.id} className="border-t border-gold/15 align-top *:py-2.5 *:pr-4.5 *:last:pr-0">
                      {/* Every column is as wide as what is in it, and the details get the rest. */}
                      <td className="w-px whitespace-nowrap">
                        <time dateTime={entry.at}>{shownTime(entry.at)}</time>
                      </td>
                      <td className="w-px whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 ${entry.level === "warning" ? "text-amber" : entry.level === "info" ? "text-ash" : ""}`}>
                          {entry.level === "warning" && <TriangleAlert aria-hidden size={15} strokeWidth={1.75} />}
                          {LEVEL_NAMES[entry.level]}
                        </span>
                      </td>
                      <td className="w-px whitespace-nowrap">{entry.area}</td>
                      <td className="max-[1199px]:min-w-42.5 min-[1200px]:w-px min-[1200px]:whitespace-nowrap">{entry.event}</td>
                      <td className="w-full wrap-anywhere text-ash">{entry.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {shown.entries.length < count && (
              <p className="mt-4 flex flex-wrap items-center gap-3.5 text-sm">
                <QuietButton disabled={loadingMore} onClick={more}>
                  Show more
                </QuietButton>
                <span className="text-ash">
                  {shown.entries.length.toLocaleString("en")} of {count.toLocaleString("en")} shown, newest first
                </span>
              </p>
            )}
          </>
        ))}

      <div className="mt-8.5 max-w-2xl space-y-2 border-t border-gold/15 pt-4.5 text-sm text-ash">
        <p>
          Times are saved in UTC and shown in this device&apos;s time ({zone}). The file holds every entry of the range, not only the ones shown here, and each of its rows says how far its time is from UTC.
        </p>
        {logs && (
          <p>
            The log holds {logs.total.toLocaleString("en")} of at most {logs.most.toLocaleString("en")} entries; when it is full, the oldest are removed. It holds no visitors&apos; addresses and no visits.
          </p>
        )}
      </div>
    </div>
  );
}

/** Whether the site is backed up. The files themselves are in the backup storage, which only its owner opens, in Azure. */
function BackupLine({ backup }: { backup: LastBackup }) {
  const [state, details] = backupText(backup);
  const Icon = backup.needsLook ? TriangleAlert : DatabaseBackup;
  return (
    <p role="status" aria-label="Backups" className={`mb-5 flex max-w-205 items-start gap-2.5 border px-3.5 py-2.5 text-sm ${backup.needsLook ? "border-gold/35 bg-amber/6" : "border-gold/15"}`}>
      <Icon aria-hidden size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber" />
      <span>
        {state}. <span className="wrap-anywhere text-ash">{details}</span>
      </span>
    </p>
  );
}

/** The log on a phone: the day once, and under it what happened. Only warnings show their level; the table and the file say it for all. */
function DayList({ entries, isAll }: { entries: Entry[]; isAll: boolean }) {
  const days = byDay(entries);
  return (
    <div className="space-y-5 sm:hidden">
      {days.map(({ day, entries: own }, i) => (
        <section key={day} aria-label={day}>
          <div className="flex items-baseline justify-between gap-3 pt-2 pb-1.5">
            <h2 className="font-sans font-medium text-amber">{day}</h2>
            {/* The last day may go on below "Show more", so it isn't counted before everything is here. */}
            {(isAll || i < days.length - 1) && (
              <span className="text-[0.8125rem] text-ash">
                {own.length} {own.length === 1 ? "entry" : "entries"}
              </span>
            )}
          </div>
          <ul>
            {own.map((entry) => (
              <li key={entry.id} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 border-t border-gold/15 py-2.5">
                <time dateTime={entry.at} className="pt-0.5 text-[0.8125rem] text-ash tabular-nums">
                  {shownClock(entry.at)}
                </time>
                <div>
                  <p className={entry.level === "warning" ? "text-amber" : ""}>
                    {entry.level === "warning" && <TriangleAlert role="img" aria-label="Warning" size={15} strokeWidth={1.75} className="mr-1.5 mb-0.5 inline" />}
                    {entry.event}
                  </p>
                  <p className="text-[0.8125rem] wrap-anywhere text-ash">{[entry.area, entry.details].filter(Boolean).join(", ")}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A date and a time to the second, in the browser's own field. */
function Moment({ label, value, wrong, onChange }: { label: string; value: string | null; wrong: boolean; onChange: (value: string) => void }) {
  return (
    <label className="inline-flex items-center gap-3 text-sm text-ash">
      {label}
      <input
        type="datetime-local"
        step={1}
        value={value ?? ""}
        aria-invalid={wrong || undefined}
        onChange={(event) => onChange(event.target.value)}
        className={`${fieldStyle} h-9 w-auto! px-2.5! py-0! tabular-nums sm:text-sm! scheme-dark`}
      />
    </label>
  );
}
