import { growTraces } from "@/components/hero/traces";

const BOARD = { left: -240, right: 240, top: -150, bottom: 150 };

/** Turns a name into a number, so each project always grows the same circuit. */
function seedFrom(name: string): number {
  return [...name].reduce((seed, letter) => Math.imul(seed ^ letter.codePointAt(0)!, 16777619), 2166136261) >>> 0;
}

/** A small circuit board of the project's own, grown the way the one around the crest is. It can fill a space of any shape. */
export function ProjectCircuit({ name, fill = false }: { name: string; fill?: boolean }) {
  const traces = growTraces(seedFrom(name), { board: BOARD, roots: 18, rootRadius: 34, maxTraces: 110 });
  const path = traces.map(({ points }) => `M${points.map(([x, y]) => `${x} ${y}`).join("L")}`).join("");
  return (
    <svg
      aria-hidden
      viewBox={`${BOARD.left} ${BOARD.top} ${BOARD.right - BOARD.left} ${BOARD.bottom - BOARD.top}`}
      preserveAspectRatio={fill ? "xMidYMid slice" : undefined}
      className={`w-full ${fill ? "h-full" : "h-auto"}`}
      fill="none"
      stroke="var(--color-gold)"
      strokeWidth="1.2"
      strokeLinejoin="round"
    >
      <path d={path} className="opacity-55 transition-opacity duration-500 group-hover:opacity-100" />
      {traces.map(({ points, pad }, i) => {
        const [x, y] = points[points.length - 1];
        return <circle key={i} cx={x} cy={y} r="2.6" fill={pad === "dot" ? "var(--color-gold)" : "var(--color-ink)"} />;
      })}
      <g className="drop-shadow-[0_0_14px_rgb(255_201_104/0.7)]" stroke="none">
        <path d="M-26-16-16-26H26V16L16 26H-26Z" fill="var(--color-amber)" />
        <text textAnchor="middle" dominantBaseline="central" className="font-display text-[30px] font-semibold" fill="var(--color-ink)">
          {name.replace(/[^\p{L}\p{N}]/gu, "").charAt(0).toUpperCase()}
        </text>
      </g>
    </svg>
  );
}
