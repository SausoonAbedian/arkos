import { DifficultyMark } from "@/components/tracked/difficulty";
import { LocalTime } from "@/components/tracked/local-time";
import { RingChart } from "@/components/tracked/ring-chart";
import { en } from "@/content/en";
import type { LeetCodePage } from "@/lib/tracked";
import { Card, CardTop } from "./card";

const { leetcode } = en;
const MOST = 5;

/** The numbers, and the problems solved last. The page has all of them, with every try. */
export function LeetCodeCard({ page }: { page: LeetCodePage }) {
  const latest = page.problems.slice(0, MOST);
  return (
    <Card id="leetcode">
      <CardTop title={leetcode.title} href="/leetcode" more={leetcode.all} />
      <div className="mt-10 grid items-center gap-x-12 gap-y-12 cards:mt-[clamp(1rem,5svh,3.5rem)] lg:grid-cols-[auto_1fr]">
        <div className="rise-on-scroll [--wait:0.08s]">
          <RingChart solved={page.solved} available={page.available} compact />
        </div>
        {latest.length > 0 && (
          <div className="min-w-0">
            <h3 className="rise-on-scroll text-xl font-medium [--wait:0.17s]">{leetcode.latest}</h3>
            <ul className="mt-3 [--first:0.26s]">
              {latest.map(({ number, title, difficulty, lastSolvedAt }) => (
                <li key={number} className="rise-on-scroll flex items-baseline gap-3 border-b border-gold/25 py-2.5 first:border-t cards:py-[clamp(0.35rem,1.1svh,0.75rem)]">
                  <DifficultyMark difficulty={difficulty} />
                  <span className="sr-only">{leetcode.levels[difficulty]}: </span>
                  <span className="min-w-0 flex-1 truncate" title={title}>
                    {title}
                  </span>
                  <span className="shrink-0 text-sm text-ash">
                    <LocalTime at={lastSolvedAt} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}
