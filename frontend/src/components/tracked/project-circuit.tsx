import { growTraces } from "@/components/hero/traces";
import type { Project } from "@/lib/tracked";

const BOARD = { left: -240, right: 240, top: -150, bottom: 150 };
/** Half the processor's width, how far its legs reach, and how many it has on each side. */
const CHIP = 70;
const LEG = 13;
const LEGS = 7;
const legs = Array.from({ length: LEGS }, (_, i) => {
  const at = Math.round((18 - CHIP + (i * (2 * CHIP - 36)) / (LEGS - 1)) * 10) / 10;
  return `M${at} ${-CHIP}v${-LEG}M${at} ${CHIP}v${LEG}M${-CHIP} ${at}h${-LEG}M${CHIP} ${at}h${LEG}`;
}).join("");
/** The letter stands on a 64 by 64 grid, drawn this large. */
const LETTER = 86;
/** The Arkos mark's square picture. */
const MARK = 94;
/** This site's own repository. */
const OWN = "arkos";

/** Turns a name into a number, so each project always grows the same circuit. */
function seedFrom(name: string): number {
  return [...name].reduce((seed, letter) => Math.imul(seed ^ letter.codePointAt(0)!, 16777619), 2166136261) >>> 0;
}

/**
 * A small circuit board of the project's own, grown the way the one around the crest is, around a processor with the
 * project's first letter on it. This site's own project carries the Arkos mark. It can fill a space of any shape.
 *
 * The traces are a picture of their own under the processor's. They light up under the mouse, and if the processor were
 * in the same picture, browsers would redraw it for that, with its gold in another shade for as long as the fade lasts.
 * The processor is a picture of its own too: it is as large as the circuit around it, but in a wide, low space it stays
 * small enough to fit (.project-chip in globals.css).
 */
export function ProjectCircuit({ project: { name }, fill = false }: { project: Project; fill?: boolean }) {
  const seed = seedFrom(name);
  const traces = growTraces(seed, { board: BOARD, roots: 18, rootRadius: 34, maxTraces: 110 });
  const path = traces.map(({ points }) => `M${points.map(([x, y]) => `${x} ${y}`).join("L")}`).join("");
  // Several of these can be on one page, and each needs its own.
  const [metal, hot] = [`metal-${seed}`, `hot-${seed}`];
  const picture = {
    viewBox: `${BOARD.left} ${BOARD.top} ${BOARD.right - BOARD.left} ${BOARD.bottom - BOARD.top}`,
    preserveAspectRatio: fill ? "xMidYMid slice" : undefined,
    fill: "none",
    stroke: "var(--color-gold)",
    strokeWidth: "1.2",
    strokeLinejoin: "round",
  } as const;
  return (
    <div aria-hidden className={`project-picture relative overflow-hidden ${fill ? "size-full" : "aspect-[8/5] w-full"}`}>
      <svg {...picture} className="absolute inset-0 size-full opacity-55 transition-opacity duration-700 ease-out will-change-[opacity] group-hover:opacity-100">
        <path d={path} />
      </svg>
      <svg {...picture} className="absolute inset-0 size-full">
        {traces.map(({ points, pad }, i) => {
          const [x, y] = points[points.length - 1];
          return <circle key={i} cx={x} cy={y} r="2.6" fill={pad === "dot" ? "var(--color-gold)" : "var(--color-ink)"} />;
        })}
      </svg>
      <svg {...picture} preserveAspectRatio={undefined} className="project-chip">
        <defs>
          <linearGradient id={metal} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8a6426" />
            <stop offset=".3" stopColor="#f5d896" />
            <stop offset=".55" stopColor="#b98a3c" />
            <stop offset=".78" stopColor="#fff0c4" />
            <stop offset="1" stopColor="#7a5520" />
          </linearGradient>
          <linearGradient id={hot} gradientUnits="userSpaceOnUse" x1="0" y1="4" x2="0" y2="60">
            <stop offset="0" stopColor="#fffdf6" />
            <stop offset=".5" stopColor="var(--color-hot)" />
            <stop offset="1" stopColor="var(--color-amber)" />
          </linearGradient>
        </defs>
        <g className="drop-shadow-[0_0_22px_rgb(255_184_74/0.5)]" stroke={`url(#${metal})`}>
          <path d={legs} strokeWidth="5" />
          <rect x={-CHIP} y={-CHIP} width={2 * CHIP} height={2 * CHIP} rx="9" fill="var(--color-ink)" strokeWidth="3" />
          <rect x={10 - CHIP} y={10 - CHIP} width={2 * CHIP - 20} height={2 * CHIP - 20} rx="4" fill="#141210" stroke="var(--color-gold)" strokeOpacity=".45" strokeWidth="1" />
          <circle cx={20 - CHIP} cy={20 - CHIP} r="3" fill="var(--color-gold)" stroke="none" />
          {name.toLowerCase() === OWN ? (
            <image href="/arkos-mark.svg" x={-MARK / 2} y={-MARK / 2} width={MARK} height={MARK} />
          ) : (
            <g transform={`translate(${-LETTER / 2} ${-LETTER / 2}) scale(${LETTER / 64})`}>
              <text x="32" y="33" textAnchor="middle" dominantBaseline="central" className="font-display text-[46px] font-semibold" fill={`url(#${hot})`} stroke="none">
                {name.replace(/[^\p{L}\p{N}]/gu, "").charAt(0).toUpperCase()}
              </text>
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}
