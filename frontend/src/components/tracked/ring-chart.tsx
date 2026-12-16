"use client";

import { useState } from "react";
import { useText } from "@/components/language/text-provider";
import { DIFFICULTIES, ringParts, type Counts, type Difficulty } from "@/lib/tracked";
import { DIFFICULTY_COLORS, DifficultyMark } from "./difficulty";

const RADIUS = 84;
const LENGTH = 2 * Math.PI * RADIUS;
/** The space between two parts, in the drawing's units. */
const GAP = 3;

/** How much of what was solved is easy, medium and hard. The table beside it says the same in numbers. */
export function RingChart({ solved, available }: { solved: Counts; available: Counts }) {
  const { t, number } = useText();
  const [active, setActive] = useState<Difficulty>();
  const total = DIFFICULTIES.reduce((sum, difficulty) => sum + solved[difficulty], 0);
  const parts = ringParts(solved).filter(({ share }) => share > 0);
  const percent = (difficulty: Difficulty) => (total === 0 ? 0 : Math.round((solved[difficulty] / total) * 100));
  return (
    <div className="flex flex-wrap items-center gap-x-14 gap-y-8">
      <svg viewBox="0 0 200 200" className="size-60 sm:size-72" role="img" aria-label={t("leetcode.chart", { total, easy: percent("easy"), medium: percent("medium"), hard: percent("hard") })}>
        <circle cx="100" cy="100" r={RADIUS} fill="none" stroke="rgb(242 237 228 / 0.08)" strokeWidth="18" />
        {parts.map(({ difficulty, start, share }) => (
          <circle
            key={difficulty}
            cx="100"
            cy="100"
            r={RADIUS}
            fill="none"
            stroke={DIFFICULTY_COLORS[difficulty]}
            strokeWidth={active === difficulty ? 24 : 18}
            strokeDasharray={`${Math.max(share * LENGTH - (parts.length > 1 ? GAP : 0), 1)} ${LENGTH}`}
            strokeDashoffset={-start * LENGTH}
            transform="rotate(-90 100 100)"
            opacity={active && active !== difficulty ? 0.35 : 1}
            className="transition-[stroke-width,opacity] duration-200"
            onPointerEnter={() => setActive(difficulty)}
            onPointerLeave={() => setActive(undefined)}
          />
        ))}
        <text x="100" y="96" textAnchor="middle" className="font-display text-[38px] font-medium" fill="var(--color-ivory)">
          {number(active ? solved[active] : total)}
        </text>
        <text x="100" y="120" textAnchor="middle" className="text-[13px]" fill="var(--color-ash)">
          {active ? `${t(`leetcode.${active}`)}, ${percent(active)}%` : t("leetcode.solved")}
        </text>
      </svg>
      <table className="text-left tabular-nums">
        <thead className="sr-only">
          <tr>
            <th scope="col">{t("leetcode.column.difficulty")}</th>
            <th scope="col">{t("leetcode.solved")}</th>
            <th scope="col">{t("leetcode.available")}</th>
          </tr>
        </thead>
        <tbody>
          {DIFFICULTIES.map((difficulty) => (
            <tr key={difficulty} onPointerEnter={() => setActive(difficulty)} onPointerLeave={() => setActive(undefined)} className={active && active !== difficulty ? "opacity-50" : ""}>
              <th scope="row" className="py-2 pr-8 text-lg font-normal">
                <span className="mr-3">
                  <DifficultyMark difficulty={difficulty} />
                </span>
                {t(`leetcode.${difficulty}`)}
              </th>
              <td className="py-2 pr-3 text-right font-display text-2xl">{number(solved[difficulty])}</td>
              <td className="py-2 text-ash">
                {t("leetcode.of", { count: available[difficulty] })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
