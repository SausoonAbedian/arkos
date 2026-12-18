import type { ReactNode } from "react";
import type { Subject } from "@/lib/project-icon";

/**
 * One drawing per subject, on a 64 by 64 grid: `lines` are stroked, `lit` is the one filled part that glows.
 * They are our own drawings, with no product's logo among them.
 */
export const PROJECT_ICONS: Record<Exclude<Subject, "mark">, { lines: ReactNode; lit: ReactNode }> = {
  // Code between brackets, with a spark.
  assistant: {
    lines: <path d="M19 16 4 32l15 16M45 16l15 16-15 16" />,
    lit: <path d="M32 17c1.3 9.7 5.3 13.2 13 15-7.7 1.8-11.7 5.3-13 15-1.3-9.7-5.3-13.2-13-15 7.7-1.8 11.7-5.3 13-15z" />,
  },
  // A pulse on a scope.
  signal: {
    lines: (
      <>
        <circle cx="32" cy="32" r="25" />
        <path d="M2 32h14l5-13 8 28 6-21 4 6h23" />
      </>
    ),
    lit: <circle cx="49.7" cy="14.3" r="4.5" />,
  },
  // A question that branches, and the branch that was taken.
  decisions: {
    lines: (
      <>
        <path d="M32 4l10 10-10 10-10-10zM32 24v9M14 44V33h36v11M9 40l5 5 5-5M45 40l5 5 5-5" />
        <circle cx="14" cy="55" r="4.5" />
      </>
    ),
    lit: <circle cx="50" cy="55" r="5.5" />,
  },
  key: {
    lines: (
      <>
        <circle cx="18" cy="32" r="13" />
        <path d="M31 32h29M49 32v11M57 32v8" />
      </>
    ),
    lit: <circle cx="18" cy="32" r="5" />,
  },
  // The test pyramid.
  tests: {
    lines: <path d="M32 6 60 56H4zM20.8 26h22.400M12.4 41h39.2" />,
    lit: <path d="M32 6 43.2 26H20.800z" />,
  },
  // Steps that split, run side by side and meet again.
  pipeline: {
    lines: (
      <>
        <circle cx="10" cy="42" r="6" />
        <circle cx="32" cy="42" r="6" />
        <circle cx="32" cy="18" r="6" />
        <path d="M16 42h10M38 42h8M10 36V24a6 6 0 0 1 6-6h10M38 18h10a6 6 0 0 1 6 6v11" />
      </>
    ),
    lit: <circle cx="54" cy="42" r="7" />,
  },
  tickets: {
    lines: <path d="M6 18h52v9a5 5 0 0 0 0 10v9H6v-9a5 5 0 0 0 0-10zM40 22v4M40 30v4M40 38v4M14 28h16M14 36h10" />,
    lit: <circle cx="49" cy="32" r="3.5" />,
  },
  // Messages waiting in line, and one that arrived.
  queue: {
    lines: (
      <>
        <rect x="2" y="22" width="11" height="20" rx="2" />
        <path d="M31 32h7M35 28l4 4-4 4M46 32l4 4 7-8" />
        <circle cx="51" cy="32" r="11" />
      </>
    ),
    lit: <rect x="16" y="22" width="11" height="20" rx="2" />,
  },
  // Two that talk to each other.
  services: {
    lines: (
      <>
        <rect x="3" y="19" width="20" height="26" rx="3" />
        <rect x="41" y="19" width="20" height="26" rx="3" />
        <path d="M27 27h10M33 23l4 4-4 4M37 37H27M31 33l-4 4 4 4" />
      </>
    ),
    lit: (
      <>
        <circle cx="13" cy="32" r="3.5" />
        <circle cx="51" cy="32" r="3.5" />
      </>
    ),
  },
  cloud: {
    lines: <path d="M18 50a12 12 0 0 1-2-23.800A16 16 0 0 1 46.5 22 14 14 0 0 1 48 50z" />,
    lit: <path d="M32 27l8 9h-5v9h-6v-9h-5z" />,
  },
  // A box, seen from a corner.
  container: {
    lines: <path d="M32 6 54 18v26L32 58 10 44V18zM10 18l22 13 22-13M32 31v27" />,
    lit: <path d="M32 11.5 45 18.6 32 26 19 18.600z" />,
  },
  // A database, made fast.
  tuning: {
    lines: (
      <>
        <ellipse cx="28" cy="14" rx="18" ry="7" />
        <path d="M10 14v32c0 3.9 8 7 18 7 1.7 0 3.3-.1 4.8-.3M46 14v10M10 25c0 3.9 8 7 18 7s18-3.1 18-7M10 36c0 3.9 8 7 18 7 1.2 0 2.4 0 3.5-.1" />
      </>
    ),
    lit: <path d="M49 27 36 46h8l-4 15 15-20h-8l4-14z" />,
  },
  // A database on one side, code on the other.
  mapping: {
    lines: (
      <>
        <ellipse cx="15" cy="18" rx="12" ry="5" />
        <path d="M3 18v28c0 2.8 5.4 5 12 5s12-2.2 12-5V18M3 32c0 2.8 5.4 5 12 5s12-2.2 12-5" />
        <path d="M45 14c-4 0-5 2-5 5v8c0 3-1.5 5-4 5 2.5 0 4 2 4 5v8c0 3 1 5 5 5M53 14c4 0 5 2 5 5v8c0 3 1.5 5 4 5-2.5 0-4 2-4 5v8c0 3-1 5-5 5" />
      </>
    ),
    lit: <circle cx="49" cy="32" r="3.5" />,
  },
  // A browser window.
  site: {
    lines: (
      <>
        <rect x="5" y="9" width="54" height="46" rx="4" />
        <path d="M5 21h54M12 15h.01M19 15h.01M37 30h15M37 38h15M37 46h9" />
      </>
    ),
    lit: <rect x="12" y="28" width="18" height="20" rx="2" />,
  },
  // Solved, solved, next.
  problems: {
    lines: (
      <>
        <rect x="6" y="44" width="11" height="11" rx="2" />
        <path d="M25 15.500h33M25 32.500h33M25 49.500h20" />
      </>
    ),
    lit: (
      <>
        <rect x="5" y="9" width="13" height="13" rx="2.5" />
        <rect x="5" y="26" width="13" height="13" rx="2.5" />
      </>
    ),
  },
  tracker: {
    lines: <path d="M6 8v48h52M14 44l12-11 10 6 13-17" />,
    lit: <circle cx="51" cy="19" r="5.5" />,
  },
  database: {
    lines: (
      <>
        <ellipse cx="32" cy="14" rx="20" ry="8" />
        <path d="M12 14v36c0 4.4 9 8 20 8s20-3.6 20-8V14M12 26c0 4.4 9 8 20 8s20-3.6 20-8M12 38c0 4.4 9 8 20 8s20-3.6 20-8" />
      </>
    ),
    lit: <ellipse cx="32" cy="14" rx="10" ry="3.5" />,
  },
  code: {
    lines: <path d="M20 16 4 32l16 16M44 16l16 16-16 16" />,
    lit: <path d="M36 12h5.500L28 52h-5.500z" />,
  },
};
