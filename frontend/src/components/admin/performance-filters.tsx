import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { dayOf, lastOf, momentOf, PART, PARTS, READY, timeOf, within, type Part, type Range } from "@/lib/performance";
import { addDays, addMonths, longDay, monthDays, monthName } from "@/lib/visits";
import { fieldStyle } from "./ui";
import { Swatch } from "./visits-chart";

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type Props = {
  range: Range;
  /** The moment it is, and the oldest moment Azure still has numbers for. */
  now: number;
  oldest: number;
  onChange: (range: Range) => void;
  parts: ReadonlySet<Part>;
  onToggle: (part: Part) => void;
};

/** The period: ready ones that end now, a calendar to click the first and the last day, the minute each of them starts and ends at, and which parts to draw. */
export function PerformanceFilters({ range, now, oldest, onChange, parts, onToggle }: Props) {
  const [fromDay, toDay, today, oldestDay] = [dayOf(range.from), dayOf(range.to - 1), dayOf(now), dayOf(oldest)];
  const [month, setMonth] = useState(toDay.slice(0, 7));
  /** The first of two clicks in the calendar. The second one closes the range. */
  const [first, setFirst] = useState<string>();
  const { lead, days } = monthDays(month);
  const own = (from: number, to: number) => onChange(within({ from, to }, oldest, now));

  function pick(day: string) {
    const [start, end] = first === undefined ? [day, day] : day < first ? [day, first] : [first, day];
    setFirst(first === undefined ? day : undefined);
    own(momentOf(start), momentOf(addDays(end, 1)));
  }

  return (
    <>
      <div role="group" aria-label="Period" className="grid grid-cols-2 gap-1.5">
        {READY.map(([label, length]) => (
          <button
            key={label}
            type="button"
            aria-pressed={range.last === length}
            onClick={() => {
              setFirst(undefined);
              setMonth(today.slice(0, 7));
              onChange(lastOf(length));
            }}
            className="h-8 border border-gold/25 text-sm outline-offset-2 transition-colors hover:border-gold aria-pressed:border-amber aria-pressed:bg-amber/10 aria-pressed:text-amber"
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3.5 flex h-7 items-center justify-between font-medium">
        <MonthButton label="Month before" onClick={() => setMonth(addMonths(month, -1))}>
          <ChevronLeft aria-hidden size={16} />
        </MonthButton>
        <span aria-live="polite">{monthName(month)}</span>
        <MonthButton label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
          <ChevronRight aria-hidden size={16} />
        </MonthButton>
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
          // Azure has nothing for a day that is still to come, or that is older than what it keeps.
          const outside = day > today || day < oldestDay;
          return (
            <button
              key={day}
              type="button"
              aria-label={longDay(day)}
              aria-pressed={day >= fromDay && day <= toDay}
              disabled={outside}
              onClick={() => pick(day)}
              className={`h-8 text-sm tabular-nums -outline-offset-2 enabled:hover:shadow-[inset_0_0_0_1px_var(--color-amber)] ${
                day === fromDay || day === toDay ? "bg-amber font-semibold text-[#17130a]" : day > fromDay && day < toDay ? "bg-amber/14" : outside ? "text-[#6b6862]" : ""
              }`}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>

      <div className="mt-2.5 flex justify-between gap-2">
        <TimeField label="From" value={timeOf(range.from)} onChange={(time) => own(momentOf(fromDay, time), range.to)} />
        {/* Midnight as an end is the end of the last day, not its start. */}
        <TimeField label="To" value={timeOf(range.to)} onChange={(time) => own(range.from, time === "00:00" ? momentOf(addDays(toDay, 1)) : momentOf(toDay, time))} />
      </div>

      <h2 id="performance-parts" className="mt-5 mb-1.5 font-sans text-[0.8125rem] font-medium text-ash">
        Show
      </h2>
      <div role="group" aria-labelledby="performance-parts">
        {PARTS.map((part) => (
          <button
            key={part}
            type="button"
            role="checkbox"
            aria-checked={parts.has(part)}
            // The last one stays: charts of nothing say nothing.
            onClick={() => (parts.size > 1 || !parts.has(part)) && onToggle(part)}
            className="group grid w-full grid-cols-[1.125rem_minmax(0,1fr)] items-center gap-2.5 px-1 py-1.5 text-left text-sm -outline-offset-2 transition-colors hover:bg-white/5"
          >
            <span className="grid size-4.5 place-items-center border-[1.5px] border-[#8d877a] text-[#17130a] group-aria-checked:border-amber group-aria-checked:bg-amber">
              <Check aria-hidden size={12} strokeWidth={3.5} className="invisible group-aria-checked:visible" />
            </span>
            <span>
              <Swatch color={PART[part].color} />
              {PART[part].name}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

function MonthButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-7 place-items-center outline-offset-0 transition-colors hover:bg-white/7 hover:text-amber">
      {children}
    </button>
  );
}

/** A field that is being typed in holds half a time for a moment. The range changes only once it is whole. */
function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-sm">
      <span className="text-ash">{label}</span>
      <input
        // A new range from outside, such as a ready one, replaces what the field holds.
        key={value}
        type="time"
        aria-label={`${label} time`}
        defaultValue={value}
        onBlur={(event) => /^\d\d:\d\d$/.test(event.target.value) && event.target.value !== value && onChange(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        className={`${fieldStyle} h-8 w-23! px-1.5! py-0! text-sm! tabular-nums scheme-dark`}
      />
    </label>
  );
}
