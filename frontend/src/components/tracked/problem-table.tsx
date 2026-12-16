"use client";

import { Fragment, useDeferredValue, useState } from "react";
import { useText } from "@/components/language/text-provider";
import { DIFFICULTIES, findProblems, type Difficulty, type Problem, type Submission } from "@/lib/tracked";
import { DifficultyMark } from "./difficulty";
import { LocalTime } from "./local-time";

const AT_ONCE = 50;

type History = Submission[] | "loading" | "failed";

/** Every solved problem. Choosing one opens its submissions underneath, which are only fetched then. */
export function ProblemTable({ problems }: { problems: Problem[] }) {
  const { t, plural } = useText();
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>();
  const [limit, setLimit] = useState(AT_ONCE);
  const [open, setOpen] = useState<string>();
  const [histories, setHistories] = useState<Record<string, History>>({});
  const found = findProblems(problems, useDeferredValue(search), difficulty);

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
      <div className="flex flex-wrap items-end gap-x-8 gap-y-5">
        <div className="w-full max-w-sm">
          <label htmlFor="problem-search" className="mb-1.5 block text-sm text-ash">
            {t("leetcode.search")}
          </label>
          <input
            id="problem-search"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setLimit(AT_ONCE);
            }}
            className="w-full border border-ivory/20 bg-board px-3 py-2.5 text-base hover:border-gold/50 focus:border-gold focus-visible:outline-none"
          />
        </div>
        <div role="group" aria-label={t("leetcode.column.difficulty")} className="flex gap-2">
          {DIFFICULTIES.map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={difficulty === level}
              onClick={() => {
                setDifficulty(difficulty === level ? undefined : level);
                setLimit(AT_ONCE);
              }}
              className="border border-gold/30 px-3 py-2 text-sm transition-colors hover:border-gold aria-pressed:border-amber aria-pressed:bg-amber aria-pressed:text-ink"
            >
              {t(`leetcode.${level}`)}
            </button>
          ))}
        </div>
        <p role="status" className="pb-2 text-sm text-ash">
          {found.length === problems.length ? plural("leetcode.all", found.length) : t("leetcode.some", { count: found.length, total: problems.length })}
        </p>
      </div>

      <table className="mt-8 w-full text-left tabular-nums">
        <thead className="border-b border-gold/25 text-sm text-ash">
          <tr>
            <th scope="col" className="w-16 py-3 pr-3 font-normal">{t("leetcode.column.number")}</th>
            <th scope="col" className="py-3 pr-3 font-normal">{t("leetcode.column.problem")}</th>
            <th scope="col" className="py-3 pr-3 font-normal max-sm:sr-only">{t("leetcode.column.difficulty")}</th>
            <th scope="col" className="py-3 pr-3 font-normal max-md:hidden">{t("leetcode.column.solved")}</th>
            <th scope="col" className="py-3 text-right font-normal max-md:hidden">{t("leetcode.column.submissions")}</th>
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
                  </td>
                  <td className="py-3.5 pr-3 whitespace-nowrap">
                    <span className="mr-2.5">
                      <DifficultyMark difficulty={problem.difficulty} />
                    </span>
                    <span className="max-sm:text-sm">{t(`leetcode.${problem.difficulty}`)}</span>
                  </td>
                  <td className="py-3.5 pr-3 whitespace-nowrap text-ash max-md:hidden">
                    <LocalTime at={problem.lastSolvedAt} />
                  </td>
                  <td className="py-3.5 text-right text-ash max-md:hidden">{problem.submissions}</td>
                </tr>
                {expanded && (
                  <tr className="border-b border-gold/15 bg-gold/5">
                    <td colSpan={5} className="px-4 py-5 sm:px-16">
                      <SubmissionHistory problem={problem} history={histories[problem.slug] ?? "loading"} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {found.length > limit && (
        <button type="button" onClick={() => setLimit(limit + AT_ONCE)} className="mt-6 border border-gold/35 px-5 py-2.5 hover:border-gold hover:text-amber">
          {t("leetcode.more")}
        </button>
      )}
    </div>
  );
}

function SubmissionHistory({ problem, history }: { problem: Problem; history: History }) {
  const { t } = useText();
  if (history === "loading") return <p role="status">{t("leetcode.loading")}</p>;
  if (history === "failed") return <p role="alert">{t("leetcode.failed")}</p>;
  return (
    <div>
      <ul aria-label={t("leetcode.history", { problem: problem.title })} className="space-y-2">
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
          {t("leetcode.open")}
        </a>
      </p>
    </div>
  );
}
