export type Project = {
  id: number;
  name: string;
  description?: string | null;
  address: string;
  homepage?: string | null;
  stars: number;
  forks: number;
  isArchived: boolean;
  topics: string[];
  /** Bytes of code, largest first. */
  languages: { name: string; bytes: number }[];
  pushedAt: string;
};

type Tracked = { user: string; updatedAt: string; intervalMinutes: number };
export type ProjectsPage = Tracked & { projects: Project[] };

/** In order: the ring chart and its key go from one to the next. */
export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export type Counts = Record<Difficulty, number>;
export type Problem = { number: number; slug: string; title: string; difficulty: Difficulty; lastSolvedAt: string; submissions: number };
export type LeetCodePage = Tracked & { solved: Counts; available: Counts; problems: Problem[] };
export type Submission = { at: string; result: string; language?: string | null; runtime?: string | null; memory?: string | null };

/** "C# 92%, PowerShell 8%". Languages below one percent are left out, unless there is nothing else. */
export function languageShares(languages: Project["languages"]): { name: string; percent: number }[] {
  const total = languages.reduce((sum, { bytes }) => sum + bytes, 0);
  if (total === 0) return [];
  const shares = languages.map(({ name, bytes }) => ({ name, percent: Math.round((bytes / total) * 100) }));
  return shares.filter(({ percent }, i) => percent >= 1 || i === 0);
}

/** Finds problems by number, or by any part of the name. */
export function findProblems(problems: Problem[], search: string, difficulty?: Difficulty): Problem[] {
  const wanted = search.trim().toLowerCase().replace(/^#/, "");
  return problems.filter(
    (problem) =>
      (!difficulty || problem.difficulty === difficulty) &&
      (wanted === "" || (/^\d+$/.test(wanted) ? String(problem.number).startsWith(wanted) : problem.title.toLowerCase().includes(wanted))),
  );
}

/** Where each part of the ring starts and how long it is, as shares of the whole. */
export function ringParts(counts: Counts): { difficulty: Difficulty; start: number; share: number }[] {
  const total = DIFFICULTIES.reduce((sum, difficulty) => sum + counts[difficulty], 0);
  let start = 0;
  return DIFFICULTIES.map((difficulty) => {
    const share = total === 0 ? 0 : counts[difficulty] / total;
    const part = { difficulty, start, share };
    start += share;
    return part;
  });
}

export function everyWhile(minutes: number): string {
  const [amount, unit] = minutes % 1440 === 0 ? [minutes / 1440, "day"] : minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
  return amount === 1 ? `every ${unit}` : `every ${amount} ${unit}s`;
}
