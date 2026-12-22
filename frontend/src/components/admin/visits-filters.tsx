import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { addMonths, hourName, isRange, longDay, monthDays, monthName, percent, presets, sameRange, type NamedCount, type Range } from "@/lib/visits";
import { fieldStyle } from "./ui";
import { Swatch } from "./visits-chart";

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The period: ready ones, a calendar to click the first and the last day, and the hour each of them starts and ends at. */
export function PeriodPicker({ range, today, onChange }: { range: Range; today: string; onChange: (range: Range) => void }) {
  const [month, setMonth] = useState(range.to.slice(0, 7));
  /** The first of two clicks in the calendar. The second one closes the range. */
  const [first, setFirst] = useState<string>();
  const { lead, days } = monthDays(month);

  function pick(day: string) {
    if (first === undefined) {
      setFirst(day);
      onChange({ from: day, fromHour: 0, to: day, toHour: 24 });
    } else {
      setFirst(undefined);
      onChange({ from: day < first ? day : first, fromHour: 0, to: day < first ? first : day, toHour: 24 });
    }
  }

  return (
    <div>
      <div role="group" aria-label="Period" className="grid grid-cols-2 gap-1.5">
        {presets(today).map(({ label, range: ready }) => (
          <button
            key={label}
            type="button"
            aria-pressed={sameRange(ready, range)}
            onClick={() => {
              setFirst(undefined);
              setMonth(ready.to.slice(0, 7));
              onChange(ready);
            }}
            className="h-8 border border-gold/25 text-sm outline-offset-2 transition-colors hover:border-gold aria-pressed:border-amber aria-pressed:bg-amber/10 aria-pressed:text-amber"
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3.5 flex h-7 items-center justify-between font-medium">
        <MonthButton label="Month before" icon={<ChevronLeft aria-hidden size={16} />} onClick={() => setMonth(addMonths(month, -1))} />
        <span aria-live="polite">{monthName(month)}</span>
        <MonthButton label="Next month" icon={<ChevronRight aria-hidden size={16} />} onClick={() => setMonth(addMonths(month, 1))} />
      </div>
      <div role="group" aria-label={`Days of ${monthName(month)}`} className="mt-1.5 grid grid-cols-7 gap-y-0.5 text-center">
        {WEEK.map((name) => (
          <abbr key={name} title={name} className="py-1 text-[0.6875rem] text-ash no-underline">
            {name[0]}
          </abbr>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={i} />
        ))}
        {days.map((day) => {
          const [start, end] = [day === range.from, day === range.to];
          return (
            <button
              key={day}
              type="button"
              aria-label={longDay(day)}
              aria-pressed={day >= range.from && day <= range.to}
              disabled={day > today}
              onClick={() => pick(day)}
              className={`h-8 text-sm tabular-nums -outline-offset-2 enabled:hover:shadow-[inset_0_0_0_1px_var(--color-amber)] ${
                start || end ? "bg-amber font-semibold text-[#17130a]" : day > range.from && day < range.to ? "bg-amber/14" : day > today ? "text-[#6b6862]" : ""
              }`}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>

      <div className="mt-2.5 flex justify-between gap-2">
        <HourField label="From" value={range.fromHour} hours={Array.from({ length: 24 }, (_, hour) => hour)} onChange={(fromHour) => onChange({ ...range, fromHour })} allowed={(fromHour) => isRange({ ...range, fromHour })} />
        <HourField label="To" value={range.toHour} hours={Array.from({ length: 24 }, (_, hour) => hour + 1)} onChange={(toHour) => onChange({ ...range, toHour })} allowed={(toHour) => isRange({ ...range, toHour })} />
      </div>
    </div>
  );
}

function MonthButton({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-7 place-items-center outline-offset-0 transition-colors hover:bg-white/7 hover:text-amber">
      {icon}
    </button>
  );
}

/** An hour that would end the range before it starts can't be chosen. */
function HourField({ label, value, hours, onChange, allowed }: { label: string; value: number; hours: number[]; onChange: (hour: number) => void; allowed: (hour: number) => boolean }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-sm">
      <span className="text-ash">{label}</span>
      <select aria-label={`${label} hour`} value={value} onChange={(event) => onChange(Number(event.target.value))} className={`${fieldStyle} h-8 w-auto! px-1.5! py-0! text-sm! scheme-dark`}>
        {hours.map((hour) => (
          <option key={hour} value={hour} disabled={!allowed(hour)}>
            {hourName(hour)}
          </option>
        ))}
      </select>
    </label>
  );
}

const AT_FIRST = 8;

type ListProps = {
  title: string;
  counts: NamedCount[];
  ticked: ReadonlySet<string>;
  name: (name: string) => string;
  empty: string;
  onToggle: (name: string) => void;
  /** Countries have colors, and light up in the chart when pointed at. */
  colorOf?: (name: string) => string;
  onPoint?: (name: string | undefined) => void;
  /** What the search box says. With it, a long list shows its first lines, and the rest behind "Show all" and the search. */
  find?: string;
};

/** One list to tick, several lines at once, each with its count and its share. */
export function TickList({ title, counts, ticked, name, empty, onToggle, colorOf, onPoint, find }: ListProps) {
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState("");
  const heading = useId();
  const most = Math.max(1, ...counts.map(({ count }) => count));
  const total = counts.reduce((sum, { count }) => sum + count, 0);
  const folds = find !== undefined && counts.length > AT_FIRST + 1;
  const wanted = search.trim().toLowerCase();
  // The lines that are ticked stay in view, and so does the last one, which is Unknown when there is one.
  const lines = !folds
    ? counts
    : wanted
      ? counts.filter((line) => name(line.name).toLowerCase().includes(wanted))
      : counts.filter((line, i) => all || i < AT_FIRST || ticked.has(line.name) || i === counts.length - 1);

  // A line that goes away under the pointer never tells that the pointer left it.
  const pointed = useRef<string>(undefined);
  const point = (key: string | undefined) => {
    pointed.current = key;
    onPoint?.(key);
  };
  useEffect(() => {
    if (pointed.current === undefined || lines.some((line) => line.name === pointed.current)) return;
    pointed.current = undefined;
    onPoint?.(undefined);
  }, [lines, onPoint]);

  return (
    <section aria-labelledby={heading} className="mt-5">
      <h2 id={heading} className="mb-1.5 font-sans text-[0.8125rem] font-medium text-ash">
        {title}
      </h2>
      {folds && (
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={find}
          aria-label={find}
          className={`${fieldStyle} mb-1.5 h-8.5 px-2.5! py-0! text-sm! scheme-dark`}
        />
      )}
      {counts.length === 0 && <p className="px-1 py-1 text-sm text-ash">{empty}</p>}
      {folds && lines.length === 0 && <p className="px-1 py-1 text-sm text-ash">No visits from there in this period.</p>}
      <div role="group" aria-labelledby={heading}>
        {lines.map(({ name: key, count }) => (
          <button
            key={key}
            type="button"
            role="checkbox"
            aria-checked={ticked.has(key)}
            onClick={() => onToggle(key)}
            onPointerEnter={() => point(key)}
            onPointerLeave={() => point(undefined)}
            className="group relative grid w-full grid-cols-[1.125rem_minmax(0,1fr)_auto_2.5rem] items-center gap-2.5 px-1 py-1.5 text-left text-sm -outline-offset-2 transition-colors hover:bg-white/5"
          >
            <span className="grid size-4.5 place-items-center border-[1.5px] border-[#8d877a] text-[#17130a] group-aria-checked:border-amber group-aria-checked:bg-amber">
              <Check aria-hidden size={12} strokeWidth={3.5} className="invisible group-aria-checked:visible" />
            </span>
            <span className="truncate">
              {colorOf && <Swatch color={colorOf(key)} />}
              {name(key)}
            </span>
            <span className="tabular-nums">{count.toLocaleString("en")}</span>
            <span className="text-right text-ash tabular-nums">{percent(count, total)}</span>
            <span aria-hidden className="absolute bottom-px left-8 h-0.5" style={{ width: `calc((100% - 2.25rem) * ${count / most})`, background: colorOf?.(key) ?? "#d4902f" }} />
          </button>
        ))}
      </div>
      {folds && !wanted && (
        <button type="button" onClick={() => setAll(!all)} className="px-1 py-2 text-sm text-amber outline-offset-0 hover:underline">
          {all ? "Show fewer" : `Show all ${counts.length}`}
        </button>
      )}
    </section>
  );
}
