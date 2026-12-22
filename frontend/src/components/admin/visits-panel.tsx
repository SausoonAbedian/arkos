"use client";

import { Download, ListFilter } from "lucide-react";
import { useEffect, useState } from "react";
import { LocalTime } from "@/components/tracked/local-time";
import { adminFetch, downloadFile } from "@/lib/admin-api";
import {
  change, countryColors, countryName, deviceZone, exportPath, listCounts, passes, presets, rangeText, sum, todayIn, toStacks, UNIT_TEXT, visitsPath,
  type CountryFile, type Range, type Ticks, type Visits,
} from "@/lib/visits";
import { QuietButton } from "./ui";
import { Swatch, VisitsChart } from "./visits-chart";
import { PeriodPicker, TickList } from "./visits-filters";

const PAGE_NAMES: Record<string, string> = { "/": "Home", "/about": "About", "/resume": "Resume", "/projects": "Projects", "/leetcode": "LeetCode", "/changelog": "Changelog", "/privacy": "Privacy policy", "/terms": "Terms" };
// Word and Markdown were offered once, and their counts are still there.
const FORMAT_NAMES: Record<string, string> = { designed: "Designed PDF", pdf: "Plain PDF", docx: "Word", md: "Markdown" };
const DEVICES = ["Desktop", "Phone", "Tablet"];
/** In a narrow window the countries can't all stand above the chart. */
const IN_LEGEND = 6;

type List = "country" | "page" | "file" | "device";
const NOTHING: Record<List, ReadonlySet<string>> = { country: new Set(), page: new Set(), file: new Set(), device: new Set() };

export function VisitsPanel() {
  // The counts are kept in UTC and shown on the clock of the device, wherever it is.
  const [zone] = useState(deviceZone);
  const [range, setRange] = useState<Range>(() => presets(todayIn(zone))[1].range);
  const [downloads, setDownloads] = useState(false);
  const [busiest, setBusiest] = useState(false);
  const [ticked, setTicked] = useState(NOTHING);
  /** Only matters in a window up to 760 px, where the filters fold away behind a button. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [lit, setLit] = useState<string>();
  /** The counts, with what they were asked for, so the lists never show one kind under the other's name. */
  const [loaded, setLoaded] = useState<{ visits: Visits; downloads: boolean }>();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    let current = true;
    adminFetch<Visits>(visitsPath(range, zone, downloads, busiest)).then(
      (visits) => {
        // An earlier, slower answer must not replace a newer one.
        if (!current) return;
        setLoaded({ visits, downloads });
        setProblem(undefined);
      },
      () => current && setProblem("The counts can't be loaded. Reload the page to try again."),
    );
    return () => {
      current = false;
    };
  }, [range, zone, downloads, busiest]);

  if (!loaded) return problem ? <p role="alert" className="text-red-300">{problem}</p> : <p role="status">Loading…</p>;

  const { visits } = loaded;
  const files = loaded.downloads;
  const ticks: Ticks = { country: ticked.country, what: files ? ticked.file : ticked.page, device: ticked.device };
  const toggle = (list: List) => (name: string) => {
    const next = new Set(ticked[list]);
    if (!next.delete(name)) next.add(name);
    setTicked({ ...ticked, [list]: next });
  };
  const tickCount = ticks.country.size + ticks.what.size + ticks.device.size;

  const rows = visits.rows.filter((row) => passes(row, ticks));
  const total = sum(rows);
  const withoutHour = sum(rows.filter(({ at }) => at === null));
  const against = change(total, sum(visits.before.filter((row) => passes(row, ticks))));
  const colorOf = countryColors(visits.countries);
  const stacks = toStacks(visits, rows);
  const countries = listCounts(visits.rows, ticks, "country");
  // The largest first, as in the list.
  const inChart = countries.filter(({ name, count }) => count > 0 && (ticks.country.size === 0 || ticks.country.has(name))).map(({ name }) => name);
  const things = files ? "resume downloads" : "page views";
  const thing = files ? "resume download" : "page view";
  // The ticks are only to blame when there is something without them.
  const empty = `No ${files ? "downloads" : "page views"} ${sum(visits.rows) === 0 ? "in this period" : "match the filters"}.`;

  return (
    <div className="grid items-start gap-5 pb-24 min-[761px]:grid-cols-[292px_minmax(0,1fr)] min-[761px]:gap-8.5">
      <div>
        <QuietButton
          aria-expanded={filtersOpen}
          aria-controls="visit-filters"
          onClick={() => setFiltersOpen(!filtersOpen)}
          className="inline-flex h-9.5 items-center gap-2 aria-expanded:border-gold min-[761px]:hidden"
        >
          <ListFilter aria-hidden size={16} />
          Filters{tickCount > 0 && ` (${tickCount})`}
        </QuietButton>
        <aside id="visit-filters" aria-label="Filters" className={`border border-gold/25 bg-board p-4 max-[760px]:mt-2.5 ${filtersOpen ? "" : "max-[760px]:hidden"}`}>
          <PeriodPicker range={range} today={visits.today} onChange={setRange} />
          <TickList title="Countries" counts={countries} ticked={ticks.country} name={countryName} empty={empty} onToggle={toggle("country")} colorOf={colorOf} onPoint={setLit} find="Find a country" />
          {files ? (
            <TickList title="File" counts={listCounts(visits.rows, ticks, "what")} ticked={ticks.what} name={(format) => FORMAT_NAMES[format] ?? format} empty={empty} onToggle={toggle("file")} />
          ) : (
            <TickList title="Pages" counts={listCounts(visits.rows, ticks, "what")} ticked={ticks.what} name={(page) => PAGE_NAMES[page] ?? page} empty={empty} onToggle={toggle("page")} />
          )}
          <TickList title="Devices" counts={listCounts(visits.rows, ticks, "device", DEVICES)} ticked={ticks.device} name={(device) => device} empty={empty} onToggle={toggle("device")} />
          {tickCount > 0 && (
            <button type="button" onClick={() => setTicked(NOTHING)} className="mt-3 p-2 text-sm text-ash underline underline-offset-3 outline-offset-0 hover:text-ivory">
              Clear filters
            </button>
          )}
        </aside>
      </div>

      <div>
        {/* The switches and the file stay together when the row gets too narrow for the period beside them. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <p className="text-[1.0625rem] font-medium">{rangeText(range)}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Choice label="What is counted" options={[["Page views", !downloads, () => setDownloads(false)], ["Resume downloads", downloads, () => setDownloads(true)]]} />
            <Choice label="What a bar is" options={[["Day by day", !busiest, () => setBusiest(false)], ["Busiest hours", busiest, () => setBusiest(true)]]} />
            <QuietButton
              aria-label="Download as CSV"
              title={tickCount > 0 ? `The ${things} that match the filters` : "Everything in this period, page views and downloads"}
              onClick={() => downloadFile(exportPath(range, zone, downloads, ticks)).catch(() => setProblem("The file couldn't be made. Try again."))}
              className="inline-flex h-9.5 items-center gap-2 bg-board"
            >
              <Download aria-hidden size={16} />
              CSV
            </QuietButton>
          </div>
        </div>
        {problem && <p role="alert" className="mt-4 text-red-300">{problem}</p>}

        <section aria-label={files ? "Resume downloads" : "Page views"} className="mt-7.5">
          <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-3">
            <span className="whitespace-nowrap">
              <span className="mr-2 font-display text-[2.375rem] leading-[1.1]">{total.toLocaleString("en")}</span>
              <span className="text-ash">{total === 1 ? thing : things}</span>
            </span>
            {against && <span className="whitespace-nowrap">{against} against the period before</span>}
          </p>
          {/* Without bars there is nothing to explain, but its line stays, so the page doesn't jump. */}
          <p className={`mt-2 mb-4.5 text-sm text-ash ${total === 0 ? "invisible" : ""}`}>
            {UNIT_TEXT[visits.unit]}
            {withoutHour > 0 && ` ${withoutHour.toLocaleString("en")} of these ${things} ${withoutHour === 1 ? "was" : "were"} counted before hours were kept, so ${withoutHour === 1 ? "it is" : "they are"} in the total, not in the bars.`}
          </p>
          {inChart.length > 0 && (
            <p className="mb-3.5 flex flex-wrap gap-x-4.5 gap-y-1.5 text-sm min-[761px]:hidden">
              {inChart.slice(0, IN_LEGEND).map((country) => (
                <span key={country}>
                  <Swatch color={colorOf(country)} />
                  {countryName(country)}
                </span>
              ))}
              {inChart.length > IN_LEGEND && <span className="text-ash">and {inChart.length - IN_LEGEND} more under Filters</span>}
            </p>
          )}
          {total === 0 ? (
            // As tall as the chart with the line of dates below it.
            <p className="grid h-60.5 place-items-center border border-gold/25 px-4 text-center text-ash min-[761px]:h-105.5">{empty}</p>
          ) : (
            <VisitsChart stacks={stacks} colorOf={colorOf} lit={lit} what={files ? "Resume downloads" : "Page views"} />
          )}
        </section>

        <div className="mt-12 max-w-2xl space-y-2 border-t border-gold/25 pt-6 text-sm text-ash">
          <p>
            Only totals are kept: how often a page was opened per hour, country and device. One person can count more than once. Hours are saved in UTC and shown in this device&apos;s time ({visits.zone}).
            {visits.hoursSince && (
              <>
                {" "}
                Hours are counted since <LocalTime at={visits.hoursSince} />; earlier days are whole days in UTC.
              </>
            )}{" "}
            Your own visits while signed in here aren&apos;t counted.
          </p>
          <CountryFileNote file={visits.countryFile} />
        </div>
      </div>
    </div>
  );
}

/** Two things to choose between, side by side. */
function Choice({ label, options }: { label: string; options: [text: string, on: boolean, choose: () => void][] }) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-9.5 border border-gold/35 bg-board p-[3px]">
      {options.map(([text, on, choose]) => (
        <button key={text} type="button" aria-pressed={on} onClick={choose} className="px-3 text-sm whitespace-nowrap text-ash outline-offset-2 transition-colors hover:text-ivory aria-pressed:bg-[#2a251a] aria-pressed:text-amber">
          {text}
        </button>
      ))}
    </div>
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
