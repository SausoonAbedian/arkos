"use client";

import { ChevronLeft, ChevronRight, Download, ListFilter, TriangleAlert, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { adminFetch, downloadFile } from "@/lib/admin-api";
import { LEVEL_NAMES, type Entry, type Logs } from "@/lib/logs";
import {
  AROUND, axisLabels, azureSaid, chartPath, clockToSecond, exportPath, hintText, IN_FULL, lastOf, logsNearPath, MINUTE, minutesPath, minuteText, PART, PARTS, rangeText,
  unmeasured, utcOffset, waitText, within, type Chart, type Minutes, type Part, type Point, type Range,
} from "@/lib/performance";
import { deviceZone } from "@/lib/visits";
import { NumbersByNumber, NumbersTable, PerformanceCharts } from "./performance-chart";
import { PerformanceFilters } from "./performance-filters";
import { QuietButton } from "./ui";
import { Swatch } from "./visits-chart";

const keyOf = ({ from, to }: Range) => `${from}/${to}`;

/** What came back for a range: the numbers, or that the API itself didn't answer. `asked` tells a new try from the one before. */
type Answer = { key: string; asked: number; chart?: Chart };

/** A range that was read stays in reach, so that "Back" after a closer look doesn't read a long period again. */
const KEPT = 8;

export function PerformancePanel() {
  const [zone] = useState(deviceZone);
  const [range, setRange] = useState<Range>(() => lastOf(6 * 60 * MINUTE));
  /** The range shown before this one. Its charts stay until the new ones have arrived. */
  const [before, setBefore] = useState<Range>();
  /** The ranges a closer look started from, for "Back". */
  const [trail, setTrail] = useState<Range[]>([]);
  const [parts, setParts] = useState<ReadonlySet<Part>>(new Set(PARTS));
  /** The minute that was picked. Without one the box shows the busiest minute of the range. */
  const [picked, setPicked] = useState<number>();
  /** Only matters in a window up to 760 px, where the filters fold away behind a button. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [tries, setTries] = useState(0);
  const [file, setFile] = useState<"making" | "failed">();

  const answer = answers.find(({ key }) => key === keyOf(range));
  /** Read, and with numbers in it. */
  const settled = answer?.asked === tries || (answer?.chart !== undefined && answer.chart.problem === null);

  useEffect(() => {
    if (settled) return;
    let current = true;
    const keep = (chart?: Chart) => current && setAnswers((old) => [...old.filter(({ key }) => key !== keyOf(range)), { key: keyOf(range), asked: tries, chart }].slice(-KEPT));
    adminFetch<Chart>(chartPath(range)).then(keep, () => keep());
    return () => {
      current = false;
    };
  }, [range, tries, settled]);

  function show(next: Range, from: "ready" | "closer" | "back" | "own") {
    setBefore(range);
    setRange(next);
    setPicked(undefined);
    setFile(undefined);
    setTrail(from === "closer" ? [...trail, range] : from === "back" ? trail.slice(0, -1) : []);
  }

  const latest = (settled ? answer?.chart : undefined) ?? answers.find(({ key }) => before && key === keyOf(before))?.chart;
  if (!latest) return settled ? <Unreachable onRetry={() => setTries(tries + 1)} /> : <p role="status">Loading…</p>;
  if (!latest.available) {
    return (
      <Notice title="Only the live site has these numbers">
        <p>Azure measures arkos.am. This copy runs somewhere else, where nothing is measured. Open Admin on arkos.am to see them.</p>
      </Notice>
    );
  }

  const [now, oldest] = [Date.parse(latest.now), Date.parse(latest.oldest)];
  const reading = !settled;
  /** What is drawn belongs to the range that was asked for, not to the one before it. */
  const chart = settled && answer?.chart && !answer.chart.problem ? answer.chart : undefined;
  const drawn = chart ?? (reading && !latest.problem ? latest : undefined);
  const minute = chart ? (picked ?? (chart.busiest ? Date.parse(chart.busiest) : undefined)) : undefined;

  return (
    <div className="grid items-start gap-5 pb-24 min-[761px]:grid-cols-[292px_minmax(0,1fr)] min-[761px]:gap-8.5">
      <div>
        <QuietButton aria-expanded={filtersOpen} aria-controls="performance-filters" onClick={() => setFiltersOpen(!filtersOpen)} className="inline-flex h-9.5 items-center gap-2 aria-expanded:border-gold min-[761px]:hidden">
          <ListFilter aria-hidden size={16} />
          Filters
        </QuietButton>
        <aside id="performance-filters" aria-label="Filters" className={`border border-gold/25 bg-board p-4 text-sm max-[760px]:mt-2.5 ${filtersOpen ? "" : "max-[760px]:hidden"}`}>
          <PerformanceFilters
            range={range}
            now={now}
            oldest={oldest}
            onChange={(next) => show(next, next.last ? "ready" : "own")}
            parts={parts}
            onToggle={(part) => setParts(new Set(PARTS.filter((each) => (each === part) !== parts.has(each))))}
          />
        </aside>
      </div>

      <div className="@container min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3">
          <p className="mr-auto font-display text-[1.0625rem] font-medium">{rangeText(range)}</p>
          {trail.length > 0 && (
            <QuietButton onClick={() => show(trail[trail.length - 1], "back")} className="inline-flex h-9.5 items-center gap-2 bg-board">
              <Undo2 aria-hidden size={16} />
              Back
            </QuietButton>
          )}
          {chart && (
            <QuietButton
              aria-label="Download as CSV"
              title="One row for every minute of this period. A long period takes a while."
              disabled={file === "making"}
              onClick={() => {
                setFile("making");
                downloadFile(exportPath(range, zone)).then(() => setFile(undefined), () => setFile("failed"));
              }}
              className="inline-flex h-9.5 items-center gap-2 bg-board"
            >
              <Download aria-hidden size={16} />
              {file === "making" ? "Making the file…" : "CSV"}
            </QuietButton>
          )}
        </div>
        {file === "failed" && <p role="alert" className="mt-3 text-sm text-red-300">The file couldn&apos;t be made, because Azure didn&apos;t send the numbers. Try again.</p>}

        {settled && !answer?.chart && <Unreachable onRetry={() => setTries(tries + 1)} />}
        {settled && answer?.chart?.problem && (
          <Notice title="Azure didn’t send the numbers" className="mt-4.5">
            <p>The site itself works. {azureSaid(answer.chart.problem)} Nothing is lost: Azure keeps recording.</p>
            <QuietButton onClick={() => setTries(tries + 1)}>Try again</QuietButton>
          </Notice>
        )}

        {reading && !drawn && <p role="status" className="mt-2 text-sm text-ash">{waitText(range)}</p>}
        {drawn && (
          <div aria-busy={reading}>
            <p role="status" className="mt-2 text-sm text-ash">
              {reading ? waitText(range) : hintText(drawn.minutes)}
            </p>
            {/* In a narrow window the panel with the three names is folded away. */}
            <p className="mt-3 flex flex-wrap gap-x-4.5 gap-y-1.5 text-sm min-[761px]:hidden">
              {PARTS.filter((part) => parts.has(part)).map((part) => (
                <span key={part}>
                  <Swatch color={PART[part].color} />
                  {PART[part].name}
                </span>
              ))}
            </p>
            <div className={reading ? "opacity-45 transition-opacity" : ""}>
              {minute !== undefined && (
                <MinuteBox
                  // Another range starts with nothing kept: its minutes are other minutes.
                  key={keyOf(range)}
                  minute={minute}
                  picked={picked !== undefined}
                  onBusiest={() => setPicked(undefined)}
                  onStep={(step) => minute + step * MINUTE >= range.from && minute + step * MINUTE < Math.min(range.to, now) && setPicked(minute + step * MINUTE)}
                />
              )}
              {minute === undefined && chart && <p className="mt-4 mb-6.5 border border-gold/25 bg-board px-4.5 py-4 text-ash">Azure has no numbers for this period.</p>}
              <PerformanceCharts
                chart={drawn}
                parts={parts}
                minute={minute}
                onPick={setPicked}
                onZoom={(from, to) => !reading && show(within({ from, to }, oldest, now), "closer")}
              />
              <p aria-hidden className="ml-13.5 flex justify-between text-xs text-ash tabular-nums">
                {axisLabels({ from: Date.parse(drawn.from), to: Date.parse(drawn.from) + drawn.points.length * drawn.minutes * MINUTE }).map((label, i) => (
                  <span key={i}>{label}</span>
                ))}
              </p>
            </div>
            <p className="mt-5.5 max-w-170 border-t border-gold/15 pt-4 text-sm text-ash">
              Times are on this device&apos;s clock ({utcOffset(new Date(now))}). Numbers from Azure arrive a few minutes late, and it keeps them for 93 days. A time that wasn&apos;t measured is a gap in the line, never
              a zero.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Notice({ title, className = "", children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`max-w-170 space-y-3.5 border border-gold/35 px-6 py-5.5 [&>p]:text-ash ${className}`}>
      <h2 className="font-display text-[1.1875rem] font-medium">{title}</h2>
      {children}
    </div>
  );
}

function Unreachable({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="mt-4.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <p className="text-red-300">The numbers can&apos;t be loaded.</p>
      <QuietButton onClick={onRetry}>Try again</QuietButton>
    </div>
  );
}

const NOTHING: Point = { at: "", busiest: null, website: null, api: null, database: null };

type BoxProps = { minute: number; picked: boolean; onBusiest: () => void; onStep: (step: -1 | 1) => void };

/** Everything about one minute: the numbers of the three parts, and what the log says around it. */
function MinuteBox({ minute, picked, onBusiest, onStep }: BoxProps) {
  /** The minutes that were read, by their time. A step to a neighbour is in here already. */
  const [minutes, setMinutes] = useState<ReadonlyMap<number, Point>>(new Map());
  /** The minute whose reading failed, and what Azure said, or null when the API itself didn't answer. */
  const [silent, setSilent] = useState<{ minute: number; said: string | null }>();
  const [near, setNear] = useState<{ minute: number; entries: Entry[]; more: boolean }>();
  const point = minutes.get(minute);

  useEffect(() => {
    if (point) return;
    let current = true;
    adminFetch<Minutes>(minutesPath(minute - AROUND, minute + AROUND + MINUTE)).then(
      (answer) => {
        if (!current) return;
        if (answer.problem) return setSilent({ minute, said: answer.problem });
        // The asked minute is always in, also when Azure left it out, or it would be asked for again and again.
        setMinutes((old) => new Map([...old, [minute, NOTHING], ...answer.minutes.map((each) => [Date.parse(each.at), each] as const)]));
      },
      () => current && setSilent({ minute, said: null }),
    );
    return () => {
      current = false;
    };
  }, [minute, point]);

  useEffect(() => {
    let current = true;
    adminFetch<Logs>(logsNearPath(minute)).then(
      // The log comes newest first; around a minute it reads better in the order things happened.
      (logs) => current && setNear({ minute, entries: logs.entries.toReversed(), more: logs.count > logs.entries.length }),
      () => current && setNear({ minute, entries: [], more: false }),
    );
    return () => {
      current = false;
    };
  }, [minute]);

  const failed = silent?.minute === minute && !point ? silent : undefined;
  return (
    <section aria-label="One minute" className="mt-4 mb-6.5 border border-gold/25 bg-board px-4.5 py-4">
      <div className="flex items-start gap-2.5">
        <p className="mr-auto flex min-w-0 flex-wrap items-baseline gap-x-2.5">
          <span aria-live="polite" className="font-display text-[1.1875rem] font-medium">
            {minuteText(minute)}
          </span>
          <span className="text-sm text-ash">{picked ? "the minute you picked" : "the busiest minute of this period"}</span>
        </p>
        {picked && (
          <button type="button" onClick={onBusiest} className="p-2 text-sm whitespace-nowrap text-ash underline underline-offset-3 outline-offset-0 hover:text-amber">
            Busiest minute
          </button>
        )}
        <StepButton label="Minute before" onClick={() => onStep(-1)}>
          <ChevronLeft aria-hidden size={18} />
        </StepButton>
        <StepButton label="Minute after" onClick={() => onStep(1)}>
          <ChevronRight aria-hidden size={18} />
        </StepButton>
      </div>

      <div className="mt-3 min-h-37.5">
        {failed ? (
          <p role="alert" className="text-red-300">{failed.said === null ? "This minute can't be loaded." : `Azure didn't send this minute. ${azureSaid(failed.said)}`}</p>
        ) : !point ? (
          <p role="status" className="text-ash">Reading this minute…</p>
        ) : unmeasured(point) ? (
          <p className="text-ash">Azure has no numbers for this minute.</p>
        ) : (
          <>
            <NumbersTable point={point} parts={PARTS} columns={IN_FULL} className="hidden @min-[620px]:table" />
            <NumbersByNumber point={point} className="@min-[620px]:hidden" />
            {point.database?.credits != null && (
              <p className="mt-3 text-sm">
                The database has {Math.round(point.database.credits).toLocaleString("en")} processor credits left. <span className="text-ash">It saves them up while it is quiet, and gets slow when they run out.</span>
              </p>
            )}
          </>
        )}
      </div>

      <div className="mt-3.5 border-t border-gold/35 pt-3 text-sm">
        <p className="mb-1.5 text-ash">From the log, 5 minutes before and after</p>
        {near?.minute !== minute ? (
          <p className="text-ash">Reading the log…</p>
        ) : near.entries.length === 0 ? (
          <p>Nothing was logged.</p>
        ) : (
          <ul>
            {near.entries.map((entry) => (
              <li key={entry.id} className="grid grid-cols-[4.25rem_6rem_minmax(0,1fr)] gap-x-2.5 py-1 tabular-nums">
                <span>{clockToSecond(entry.at)}</span>
                <span className={`inline-flex items-center gap-1.5 self-start ${entry.level === "warning" ? "text-amber" : ""}`}>
                  {entry.level === "warning" && <TriangleAlert aria-hidden size={14} strokeWidth={1.75} />}
                  {LEVEL_NAMES[entry.level]}
                </span>
                <span>
                  {entry.event} <span className="text-ash">{entry.details}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {near?.minute === minute && near.more && <p className="mt-1.5 text-ash">And more: the Logs page has all of them.</p>}
      </div>
    </section>
  );
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-9.5 shrink-0 place-items-center border border-gold/35 outline-offset-2 transition-colors hover:border-gold hover:text-amber">
      {children}
    </button>
  );
}
