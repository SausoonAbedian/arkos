import type { Difficulty } from "@/lib/tracked";

/**
 * One gold in three steps, brighter for harder. The steps are far enough apart for people who are color-blind,
 * and the name always stands next to the color.
 */
export const DIFFICULTY_COLORS: Record<Difficulty, string> = { easy: "#9c5518", medium: "#d4902f", hard: "#ffe3a3" };

export function DifficultyMark({ difficulty }: { difficulty: Difficulty }) {
  return <span aria-hidden className="inline-block size-2.5 rotate-45" style={{ background: DIFFICULTY_COLORS[difficulty] }} />;
}
