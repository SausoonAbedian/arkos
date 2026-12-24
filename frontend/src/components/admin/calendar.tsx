import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { addMonths, longDay, monthDays, monthName } from "@/lib/visits";

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type Props = {
  /** The month it shows, such as "2026-12". */
  month: string;
  onMonth: (month: string) => void;
  /** The first and the last day of the period. */
  from: string;
  to: string;
  /** Whether a day can't be picked. */
  isOff: (day: string) => boolean;
  onPick: (day: string) => void;
};

/** One month, to click the first and the last day of a period in. */
export function Calendar({ month, onMonth, from, to, isOff, onPick }: Props) {
  const { lead, days } = monthDays(month);
  return (
    <>
      <div className="mt-3.5 flex h-7 items-center justify-between font-medium">
        <MonthButton label="Month before" icon={ChevronLeft} onClick={() => onMonth(addMonths(month, -1))} />
        <span aria-live="polite">{monthName(month)}</span>
        <MonthButton label="Next month" icon={ChevronRight} onClick={() => onMonth(addMonths(month, 1))} />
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
        {days.map((day) => (
          <button
            key={day}
            type="button"
            aria-label={longDay(day)}
            aria-pressed={day >= from && day <= to}
            disabled={isOff(day)}
            onClick={() => onPick(day)}
            className={`h-8 text-sm tabular-nums -outline-offset-2 enabled:hover:shadow-[inset_0_0_0_1px_var(--color-amber)] ${
              day === from || day === to ? "bg-amber font-semibold text-[#17130a]" : day > from && day < to ? "bg-amber/14" : isOff(day) ? "text-[#6b6862]" : ""
            }`}
          >
            {Number(day.slice(8))}
          </button>
        ))}
      </div>
    </>
  );
}

function MonthButton({ label, icon: Icon, onClick }: { label: string; icon: LucideIcon; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-7 place-items-center outline-offset-0 transition-colors hover:bg-white/7 hover:text-amber">
      <Icon aria-hidden size={16} />
    </button>
  );
}
