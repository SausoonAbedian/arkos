"use client";

import { useEffect, useState } from "react";
import { LocalTime } from "@/components/tracked/local-time";
import { adminFetch, downloadFile } from "@/lib/admin-api";
import { countryName, dayFromToday, toBars, type CountryFile, type NamedCount, type Visits } from "@/lib/visits";
import { DayChart } from "./day-chart";
import { fieldStyle, QuietButton } from "./ui";

const RANGES = [
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
  { label: "12 months", days: 365 },
];

const PAGE_NAMES: Record<string, string> = { "/": "Home", "/about": "About", "/resume": "Resume", "/projects": "Projects", "/leetcode": "LeetCode", "/privacy": "Privacy policy", "/terms": "Terms" };
// Word and Markdown were offered once, and their counts are still there.
const FORMAT_NAMES: Record<string, string> = { designed: "Designed PDF", pdf: "Plain PDF", docx: "Word", md: "Markdown" };

export function VisitsPanel() {
  const [range, setRange] = useState(() => ({ from: dayFromToday(-29), to: dayFromToday(0) }));
  const [visits, setVisits] = useState<Visits>();
  const [problem, setProblem] = useState<string>();

  const complete = range.from !== "" && range.to !== "";
  useEffect(() => {
    if (!complete) return;
    let current = true;
    adminFetch<Visits>(`/visits?from=${range.from}&to=${range.to}`).then(
      (loaded) => {
        // An earlier, slower answer must not replace a newer one.
        if (!current) return;
        setVisits(loaded);
        setProblem(undefined);
      },
      () => current && setProblem("The counts can't be loaded. Reload the page to try again."),
    );
    return () => {
      current = false;
    };
  }, [range, complete]);

  const total = visits?.days.reduce((sum, { count }) => sum + count, 0) ?? 0;
  return (
    <div className="space-y-12 pt-8 pb-24">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-5">
        <div role="group" aria-label="Period" className="flex flex-wrap gap-2">
          {RANGES.map(({ label, days }) => {
            const from = dayFromToday(1 - days);
            return (
              <QuietButton
                key={label}
                aria-pressed={range.from === from && range.to === dayFromToday(0)}
                onClick={() => setRange({ from, to: dayFromToday(0) })}
                className="aria-pressed:border-amber aria-pressed:text-amber"
              >
                {label}
              </QuietButton>
            );
          })}
        </div>
        {(["from", "to"] as const).map((end) => (
          <label key={end} className="text-sm">
            <span className="mb-1.5 block text-ivory/85">{end === "from" ? "From" : "To"}</span>
            <input type="date" value={range[end]} onChange={(event) => setRange({ ...range, [end]: event.target.value })} className={`${fieldStyle} w-44! scheme-dark`} />
          </label>
        ))}
        <QuietButton
          disabled={!complete}
          onClick={() => downloadFile(`/visits/export?from=${range.from}&to=${range.to}`).catch(() => setProblem("The file couldn't be made. Try again."))}
        >
          Download as CSV
        </QuietButton>
      </div>

      {problem && <p role="alert" className="text-red-300">{problem}</p>}
      {visits && (
        <>
          <DayChart bars={toBars(visits.days)} />
          <div className="grid gap-x-16 gap-y-12 md:grid-cols-2">
            <Breakdown title="Pages" counts={visits.pages} name={(page) => PAGE_NAMES[page] ?? page} empty="No page views in this period." />
            <Breakdown title="Countries" counts={visits.countries} name={countryName} empty="No page views in this period." />
            <Breakdown title="Devices" counts={visits.devices} name={(device) => device} empty="No page views in this period." />
            <Breakdown title="Resume downloads" counts={visits.downloads} name={(format) => FORMAT_NAMES[format] ?? format} empty="No downloads in this period." />
          </div>
          <div className="max-w-2xl space-y-2 border-t border-gold/25 pt-6 text-sm text-ash">
            <p>
              Only totals are kept: how often a page was opened per day, country and device. {total > 0 && "One person can count more than once. "}
              Days are in UTC. Your own visits while signed in here aren&apos;t counted.
            </p>
            <CountryFileNote file={visits.countryFile} />
          </div>
        </>
      )}
    </div>
  );
}

const AT_FIRST = 8;

function Breakdown({ title, counts, name, empty }: { title: string; counts: NamedCount[]; name: (name: string) => string; empty: string }) {
  const [all, setAll] = useState(false);
  const most = Math.max(1, ...counts.map(({ count }) => count));
  const total = counts.reduce((sum, { count }) => sum + count, 0);
  return (
    <section>
      <h2 className="text-xl font-medium">{title}</h2>
      {counts.length === 0 && <p className="mt-3 text-ash">{empty}</p>}
      <table className="mt-3 w-full tabular-nums">
        <caption className="sr-only">{title}</caption>
        <tbody>
          {counts.slice(0, all ? undefined : AT_FIRST).map(({ name: key, count }) => (
            <tr key={key}>
              <th scope="row" className="w-36 py-1.5 pr-4 text-left font-normal">
                {name(key)}
              </th>
              <td className="py-1.5">
                <div className="h-2.5 rounded-r-[4px]" style={{ width: `${(count / most) * 100}%`, background: "#d4902f" }} />
              </td>
              <td className="w-14 py-1.5 pl-4 text-right">{count.toLocaleString("en")}</td>
              <td className="w-14 py-1.5 pl-2 text-right text-ash">{Math.round((count / total) * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      {counts.length > AT_FIRST && (
        <QuietButton className="mt-3" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${counts.length}`}
        </QuietButton>
      )}
    </section>
  );
}

const FILE_PROBLEMS = {
  keyRefused: "MaxMind doesn't accept the account number and license key. Check them in the settings file.",
  rateLimited: "MaxMind's daily limit is used up. It's tried again in an hour.",
  unreachable: "MaxMind's file couldn't be downloaded. It's tried again in an hour.",
};

function CountryFileNote({ file }: { file: CountryFile }) {
  if (!file.hasKey && !file.fileDate) return <p>Countries are unknown until the MaxMind account number and license key are in the server&apos;s settings file.</p>;
  return (
    <p>
      {file.fileDate ? (
        <>
          Country data from <LocalTime at={file.fileDate} />.{" "}
        </>
      ) : (
        "No country data yet. "
      )}
      {file.problem && <span className="text-red-300">{FILE_PROBLEMS[file.problem]}</span>}
    </p>
  );
}
