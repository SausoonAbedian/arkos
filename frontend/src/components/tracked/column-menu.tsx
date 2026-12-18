import { ArrowDown, ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, ListFilter } from "lucide-react";
import type { ReactNode } from "react";
import { en } from "@/content/en";
import { isFiltered, type Column, type Filters, type NumberFilter, type Sort } from "@/lib/problem-filter";
import { DIFFICULTIES } from "@/lib/tracked";
import { DifficultyMark } from "./difficulty";

const { leetcode } = en;
const field = "w-full border border-ivory/20 bg-ink px-2.5 py-1.5 text-base text-ivory [color-scheme:dark] hover:border-gold/50 focus:border-gold focus-visible:outline-none";
/** Menus of the columns on the right open towards the left, so they stay on the page. */
const OPENS_LEFT: Column[] = ["accepted", "failed"];

type Props = {
  column: Column;
  filters: Filters;
  sort: Sort;
  open: boolean;
  /** Hides the column where there is no room for it. */
  className?: string;
  onToggle: () => void;
  onSort: (sort: Sort) => void;
  onFilter: (filters: Filters) => void;
};

/**
 * A column's heading. It opens a small menu with the two ways to sort the column and the filter that suits what the
 * column holds: numbers, a name, difficulties or days.
 */
export function ColumnMenu({ column, filters, sort, open, className = "", onToggle, onSort, onFilter }: Props) {
  const label = leetcode.columns[column];
  const sorted = sort.column === column;
  const filtered = isFiltered(filters, column);
  const right = OPENS_LEFT.includes(column);
  return (
    <th scope="col" data-column-menu={column} aria-sort={sorted ? (sort.descending ? "descending" : "ascending") : undefined} className={`relative py-3 pr-3 font-normal last:pr-0 ${className}`}>
      <button
        type="button"
        aria-label={leetcode.menu(label)}
        aria-expanded={open}
        title={column === "accepted" || column === "failed" ? leetcode.counted[column] : undefined}
        onClick={onToggle}
        className={`group flex items-center gap-1.5 outline-offset-4 transition-colors hover:text-ivory ${right ? "ml-auto" : ""} ${open || sorted || filtered ? "text-ivory" : ""}`}
      >
        {label}
        {sorted && (sort.descending ? <ArrowDown aria-hidden size={14} /> : <ArrowUp aria-hidden size={14} />)}
        <ListFilter aria-hidden size={15} className={filtered ? "text-amber" : "opacity-45 transition-opacity group-hover:opacity-100"} />
      </button>
      {open && (
        <div role="group" aria-label={leetcode.menu(label)} className={`absolute top-full z-20 w-72 border border-gold/40 bg-board p-4 text-base text-ivory shadow-[0_18px_40px_rgb(0_0_0/0.6)] ${right || column === "difficulty" ? "right-0" : "left-0"} ${column === "difficulty" ? "sm:right-auto sm:left-0" : ""}`}>
          <ColumnControls column={column} filters={filters} sort={sort} onSort={onSort} onFilter={onFilter} />
        </div>
      )}
    </th>
  );
}

/**
 * The two ways to sort a column and the filter that suits what it holds. Under a column's heading on wider screens, and
 * under "More filters" on phones for the columns that have no room there.
 */
export function ColumnControls({ column, filters, sort, onSort, onFilter }: Pick<Props, "column" | "filters" | "sort" | "onSort" | "onFilter">) {
  const sorted = sort.column === column;
  const filtered = isFiltered(filters, column);
  const set = (value: Filters[Column]) => onFilter({ ...filters, [column]: value });
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {[false, true].map((descending) => {
          const Icon = descending ? ArrowDownWideNarrow : ArrowUpNarrowWide;
          const name = leetcode.sort[column][descending ? 1 : 0];
          // The name is read out, and shown when the mouse rests on the button.
          return (
            <button
              key={String(descending)}
              type="button"
              aria-label={name}
              title={name}
              aria-pressed={sorted && sort.descending === descending}
              onClick={() => onSort({ column, descending })}
              className="grid place-items-center border border-gold/30 py-2 transition-colors hover:border-gold aria-pressed:border-amber aria-pressed:bg-amber aria-pressed:text-ink"
            >
              <Icon aria-hidden size={22} />
            </button>
          );
        })}
      </div>
      <div className="mt-4 space-y-3 border-t border-gold/20 pt-4">
        {(column === "number" || column === "accepted" || column === "failed") && <Numbers value={filters[column]} onChange={set} />}
        {column === "problem" && (
          <Labelled text={leetcode.filter.contains}>
            <input type="search" autoFocus value={filters.problem} onChange={(event) => set(event.target.value)} className={field} />
          </Labelled>
        )}
        {column === "difficulty" &&
          DIFFICULTIES.map((level) => (
            <label key={level} className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={filters.difficulty.includes(level)}
                onChange={(event) => set(DIFFICULTIES.filter((other) => (other === level ? event.target.checked : filters.difficulty.includes(other))))}
                className="size-4 accent-amber"
              />
              <DifficultyMark difficulty={level} />
              {leetcode.levels[level]}
            </label>
          ))}
        {column === "lastSolved" && <Days value={filters.lastSolved} onChange={set} />}
        {filtered && (
          <button type="button" onClick={() => set(column === "problem" ? "" : column === "difficulty" ? [] : {})} className="text-sm text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
            {leetcode.filter.clear}
          </button>
        )}
      </div>
    </>
  );
}

function Labelled({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="block text-sm text-ash">
      <span className="mb-1 block">{text}</span>
      {children}
    </label>
  );
}

/** One exact number, or a range. Asking for one clears the other, so the two never contradict each other. */
function Numbers({ value, onChange }: { value: NumberFilter; onChange: (value: NumberFilter) => void }) {
  const read = (text: string) => (text.trim() === "" || !Number.isFinite(Number(text)) ? undefined : Math.max(0, Math.trunc(Number(text))));
  const input = (key: keyof NumberFilter, change: (number: number | undefined) => NumberFilter) => (
    <input type="number" inputMode="numeric" min={0} value={value[key] ?? ""} onChange={(event) => onChange(change(read(event.target.value)))} className={field} />
  );
  return (
    <>
      <Labelled text={leetcode.filter.exactly}>{input("is", (is) => ({ is }))}</Labelled>
      <div className="grid grid-cols-2 gap-2">
        <Labelled text={leetcode.filter.from}>{input("from", (from) => ({ from, to: value.to }))}</Labelled>
        <Labelled text={leetcode.filter.to}>{input("to", (to) => ({ from: value.from, to }))}</Labelled>
      </div>
    </>
  );
}

/** From a day, up to a day, or both. The same day twice is that one day. */
function Days({ value, onChange }: { value: Filters["lastSolved"]; onChange: (value: Filters["lastSolved"]) => void }) {
  return (
    <>
      <Labelled text={leetcode.filter.from}>
        <input type="date" value={value.from ?? ""} max={value.to} onChange={(event) => onChange({ ...value, from: event.target.value || undefined })} className={field} />
      </Labelled>
      <Labelled text={leetcode.filter.to}>
        <input type="date" value={value.to ?? ""} min={value.from} onChange={(event) => onChange({ ...value, to: event.target.value || undefined })} className={field} />
      </Labelled>
      {value.from && value.to !== value.from && (
        <button type="button" onClick={() => onChange({ from: value.from, to: value.from })} className="block text-sm text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
          {leetcode.filter.oneDay}
        </button>
      )}
    </>
  );
}
