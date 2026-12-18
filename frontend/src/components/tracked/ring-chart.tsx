"use client";

import { useId, useState, type CSSProperties } from "react";
import { en } from "@/content/en";
import { DIFFICULTIES, ringParts, type Counts, type Difficulty } from "@/lib/tracked";
import { DIFFICULTY_COLORS, DifficultyMark } from "./difficulty";

const { leetcode } = en;
const RADIUS = 84;
const LENGTH = 2 * Math.PI * RADIUS;
/** The space between two parts, in the drawing's units. */
const GAP = 3;

/** How much of what was solved is easy, medium and hard. The table beside it says the same in numbers. */
export function RingChart({ solved, available, compact = false }: { solved: Counts; available: Counts; compact?: boolean }) {
  const [active, setActive] = useState<Difficulty>();
  const total = DIFFICULTIES.reduce((sum, difficulty) => sum + solved[difficulty], 0);
  const all = ringParts(solved);
  const parts = all.filter(({ share }) => share > 0);
  const built = useId();
  const percent = (difficulty: Difficulty) => (total === 0 ? 0 : Math.round((solved[difficulty] / total) * 100));
  return (
    // On phones the numbers go under the chart, and both stand in the middle.
    <div className={`flex flex-wrap items-center gap-y-8 max-sm:justify-center ${compact ? "gap-x-9" : "gap-x-14"}`}>
      {/* On the homepage, the card's circuits start around it. */}
      <div data-circuits-start>
        <svg viewBox="0 0 200 200" className={compact ? "size-52 cards:size-[clamp(11rem,34svh,17rem)]" : "size-60 sm:size-72"} role="img" aria-label={leetcode.chart(total, percent("easy"), percent("medium"), percent("hard"))}>
          <circle cx="100" cy="100" r={RADIUS} fill="none" stroke="rgb(242 237 228 / 0.08)" strokeWidth="18" />
          {/* Shows the ring up to where it is built. On the homepage it goes around once: globals.css. */}
          <mask id={built}>
            <circle className="build-ring" cx="100" cy="100" r={RADIUS} fill="none" stroke="white" strokeWidth="26" pathLength={1} strokeDasharray="1" transform="rotate(-90 100 100)" />
          </mask>
          <g mask={`url(#${built})`}>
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
          </g>
          <text x="100" y="96" textAnchor="middle" className="font-display text-[38px] font-medium" fill="var(--color-ivory)">
            {(active ? solved[active] : total).toLocaleString("en")}
          </text>
          <text x="100" y="120" textAnchor="middle" className="text-[13px]" fill="var(--color-ash)">
            {active ? `${leetcode.levels[active]}, ${percent(active)}%` : leetcode.solved}
          </text>
        </svg>
      </div>
      <table className="text-left tabular-nums">
        <thead className="sr-only">
          <tr>
            <th scope="col">{leetcode.columns.difficulty}</th>
            <th scope="col">{leetcode.solved}</th>
            <th scope="col">{leetcode.available}</th>
          </tr>
        </thead>
        <tbody>
          {all.map(({ difficulty, start }) => (
            <tr
              key={difficulty}
              onPointerEnter={() => setActive(difficulty)}
              onPointerLeave={() => setActive(undefined)}
              className={`build-row ${active && active !== difficulty ? "opacity-50" : ""}`}
              style={{ "--start": start } as CSSProperties}
            >
              <th scope="row" className="py-2 pr-8 text-lg font-normal">
                <span className="mr-3">
                  <DifficultyMark difficulty={difficulty} />
                </span>
                {leetcode.levels[difficulty]}
              </th>
              <td className="py-2 pr-3 text-right font-display text-2xl">{solved[difficulty].toLocaleString("en")}</td>
              <td className="py-2 text-ash">
                {leetcode.of} {available[difficulty].toLocaleString("en")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
