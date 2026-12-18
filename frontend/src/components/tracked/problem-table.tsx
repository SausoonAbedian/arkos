"use client";

import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronUp, ListFilter, X } from "lucide-react";
import { Fragment, useDeferredValue, useEffect, useState } from "react";
import { en } from "@/content/en";
import { COLUMNS, isFiltered, NEWEST_FIRST, NO_FILTERS, showProblems, type Column, type Filters, type Sort } from "@/lib/problem-filter";
import type { Problem, Submission } from "@/lib/tracked";
import { ColumnControls, ColumnMenu } from "./column-menu";
import { DifficultyMark } from "./difficulty";
import { LocalTime } from "./local-time";

const { leetcode } = en;
const AT_ONCE = 50;

type History = Submission[] | "loading" | "failed";

/** Columns that only fit on wider screens. On phones their values are on a second line under the problem's name. */
const HIDDEN: Partial<Record<Column, string>> = { lastSolved: "max-md:hidden", accepted: "max-md:hidden", failed: "max-md:hidden" };
/** These are sorted and filtered under "More filters" on phones, where they have no heading to open. */
const WITHOUT_HEADING = COLUMNS.filter((column) => HIDDEN[column]);

/**
 * Every solved problem. Each column's heading sorts and filters it, the way a spreadsheet's does. Choosing a problem
 * opens its submissions underneath, which are only fetched then.
 */
export function ProblemTable({ problems }: { problems: Problem[] }) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState(NEWEST_FIRST);
  const [menu, setMenu] = useState<Column>();
  const [more, setMore] = useState(false);
  const [moreOpen, setMoreOpen] = useState<Column | undefined>(WITHOUT_HEADING[0]);
  const [limit, setLimit] = useState(AT_ONCE);
  const [open, setOpen] = useState<string>();
  const [histories, setHistories] = useState<Record<string, History>>({});
  const found = showProblems(problems, useDeferredValue(filters), sort);
  const anyFilter = COLUMNS.some((column) => isFiltered(filters, column));

  // A new filter or order starts the list from its top again, with nothing open.
  const show = (nextFilters: Filters, nextSort: Sort) => {
    setFilters(nextFilters);
    setSort(nextSort);
    setLimit(AT_ONCE);
    setOpen(undefined);
  };

  // A menu closes on Escape and on a click anywhere outside it.
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => {
      if (!(event.target as Element).closest(`[data-column-menu="${menu}"]`)) setMenu(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenu(undefined);
      document.querySelector<HTMLElement>(`[data-column-menu="${menu}"] > button`)?.focus();
    };
    addEventListener("pointerdown", outside);
    addEventListener("keydown", escape);
    return () => {
      removeEventListener("pointerdown", outside);
      removeEventListener("keydown", escape);
    };
  }, [menu]);

  async function toggle(slug: string) {
    if (open === slug) return setOpen(undefined);
    setOpen(slug);
    if (Array.isArray(histories[slug])) return;
    const keep = (history: History) => setHistories((all) => ({ ...all, [slug]: history }));
    keep("loading");
    try {
      const response = await fetch(`/api/leetcode/${encodeURIComponent(slug)}/submissions`);
      keep(response.ok ? ((await response.json()) as Submission[]) : "failed");
    } catch {
      keep("failed");
    }
  }

  return (
    <div>
      <div className="flex min-h-6 flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
        <p role="status" className="text-ash">
          {leetcode.found(found.length, problems.length)}
        </p>
        {anyFilter && (
          <button type="button" onClick={() => show(NO_FILTERS, sort)} className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
            {leetcode.filter.clearAll}
          </button>
        )}
        <button
          type="button"
          aria-expanded={more}
          aria-controls="more-filters"
          onClick={() => setMore(!more)}
          className={`ml-auto flex items-center gap-2 border px-3 py-1.5 transition-colors md:hidden ${more || WITHOUT_HEADING.some((column) => isFiltered(filters, column)) ? "border-amber text-amber" : "border-gold/35 text-ivory"}`}
        >
          <ListFilter aria-hidden size={16} />
          {leetcode.filter.more}
        </button>
      </div>
      {more && (
        <div id="more-filters" className="mt-3 border border-gold/40 bg-board px-4 md:hidden">
          {WITHOUT_HEADING.map((column) => {
            const open = moreOpen === column;
            return (
              <section key={column} className="border-t border-gold/20 first:border-t-0">
                <h3>
                  <button type="button" aria-expanded={open} onClick={() => setMoreOpen(open ? undefined : column)} className="flex w-full items-center justify-between py-3 text-base">
                    <span className="flex items-center gap-2">
                      {leetcode.columns[column]}
                      {sort.column === column && (sort.descending ? <ArrowDown aria-hidden size={15} /> : <ArrowUp aria-hidden size={15} />)}
                      {isFiltered(filters, column) && <ListFilter aria-hidden size={15} className="text-amber" />}
                    </span>
                    {open ? <ChevronUp aria-hidden size={18} /> : <ChevronDown aria-hidden size={18} />}
                  </button>
                </h3>
                {open && (
                  <div className="pb-4">
                    <ColumnControls column={column} filters={filters} sort={sort} onSort={(next) => show(filters, next)} onFilter={(next) => show(next, sort)} />
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <table className="mt-4 w-full text-left tabular-nums">
        <thead className="border-b border-gold/25 text-sm text-ash">
          <tr>
            {COLUMNS.map((column) => (
              <ColumnMenu
                key={column}
                column={column}
                filters={filters}
                sort={sort}
                open={menu === column}
                className={`${HIDDEN[column] ?? ""} ${column === "number" ? "w-20" : ""}`}
                onToggle={() => setMenu(menu === column ? undefined : column)}
                onSort={(next) => show(filters, next)}
                onFilter={(next) => show(next, sort)}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {found.slice(0, limit).map((problem) => {
            const expanded = open === problem.slug;
            return (
              <Fragment key={problem.slug}>
                <tr onClick={() => toggle(problem.slug)} className={`cursor-pointer border-b border-gold/15 transition-colors hover:bg-gold/5 ${expanded ? "bg-gold/10" : ""}`}>
                  <td className="py-3.5 pr-3 text-ash">{problem.number}</td>
                  <td className="py-3.5 pr-3">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={(event) => {
                        // The row around it reacts to clicks as well.
                        event.stopPropagation();
                        void toggle(problem.slug);
                      }}
                      className="text-left hover:text-amber"
                    >
                      {problem.title}
                    </button>
                    {/* What the columns to the right say, where there is no room for them. */}
                    <span className="mt-1 flex items-center gap-1.5 text-[0.8125rem] whitespace-nowrap text-ash md:hidden">
                      <LocalTime at={problem.lastSolvedAt} />
                      <span aria-hidden className="opacity-50">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-amber">
                        <Check aria-hidden size={13} />
                        {problem.accepted}
                        <span className="sr-only"> {leetcode.columns.accepted.toLowerCase()}</span>
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <X aria-hidden size={13} />
                        {problem.failed}
                        <span className="sr-only"> {leetcode.columns.failed.toLowerCase()}</span>
                      </span>
                    </span>
                  </td>
                  <td className="py-3.5 pr-3 whitespace-nowrap">
                    <span className="mr-2.5">
                      <DifficultyMark difficulty={problem.difficulty} />
                    </span>
                    <span className="max-sm:text-sm">{leetcode.levels[problem.difficulty]}</span>
                  </td>
                  <td className="py-3.5 pr-3 whitespace-nowrap text-ash max-md:hidden">
                    <LocalTime at={problem.lastSolvedAt} />
                  </td>
                  <td className="py-3.5 pr-3 text-right max-md:hidden">{problem.accepted}</td>
                  <td className="py-3.5 text-right text-ash max-md:hidden">{problem.failed}</td>
                </tr>
                {expanded && (
                  <tr className="border-b border-gold/15 bg-gold/5">
                    <td colSpan={COLUMNS.length} className="px-4 py-5 sm:px-16">
                      <SubmissionHistory problem={problem} history={histories[problem.slug] ?? "loading"} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {found.length === 0 && (
            <tr>
              <td colSpan={COLUMNS.length} className="py-10 text-center text-ash">
                {leetcode.none}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {found.length > limit && (
        <button type="button" onClick={() => setLimit(limit + AT_ONCE)} className="mt-6 border border-gold/35 px-5 py-2.5 hover:border-gold hover:text-amber">
          {leetcode.more}
        </button>
      )}
    </div>
  );
}

function SubmissionHistory({ problem, history }: { problem: Problem; history: History }) {
  if (history === "loading") return <p role="status">{leetcode.loading}</p>;
  if (history === "failed") return <p role="alert">{leetcode.failed}</p>;
  return (
    <div>
      <ul aria-label={leetcode.history(problem.title)} className="space-y-2">
        {history.map((submission, i) => {
          const accepted = submission.result === "Accepted";
          return (
            <li key={i} className="flex flex-wrap gap-x-6 gap-y-0.5">
              <span className="w-44 text-ash">
                <LocalTime at={submission.at} withTime />
              </span>
              <span className="w-48">
                <svg aria-hidden viewBox="0 0 12 12" className={`mr-2 inline size-3 ${accepted ? "stroke-amber" : "stroke-ash"}`} fill="none" strokeWidth="2">
                  <path d={accepted ? "M1 6.5 4.5 10 11 2" : "M2 2l8 8M10 2l-8 8"} />
                </svg>
                {submission.result}
              </span>
              <span className="text-ash">{[submission.language, submission.runtime, submission.memory].filter(Boolean).join(" · ")}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-4">
        <a href={`https://leetcode.com/problems/${problem.slug}/`} rel="noopener" className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
          {leetcode.open}
        </a>
      </p>
    </div>
  );
}
