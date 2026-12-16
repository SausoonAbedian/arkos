/** A run of circuit that draws itself as the next section scrolls into view. */
export function CircuitDivider({ flip = false }: { flip?: boolean }) {
  const paths = [
    "M0 60H210L240 90H470L500 60H720",
    "M0 74H196L226 104H430L444 90",
    "M120 60L148 32H330L352 54",
    "M500 60L540 20H690L704 34",
    "M600 60L628 88H700",
    "M240 90L262 112H400",
  ];
  const ends = [[720, 60], [444, 90], [352, 54], [704, 34], [700, 88], [400, 112]];
  return (
    <svg
      aria-hidden
      viewBox="0 0 740 130"
      className={`draw-on-scroll h-auto w-full max-w-[46rem] ${flip ? "ml-auto -scale-x-100" : ""}`}
      fill="none"
      stroke="var(--color-gold)"
      strokeWidth="1.2"
    >
      {paths.map((path) => <path key={path} d={path} pathLength={1} />)}
      {ends.map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r="4" fill="var(--color-ink)" />)}
    </svg>
  );
}
