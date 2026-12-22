import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import {
  CHARTS, IN_FULL, IN_SHORT, indexOf, lengthText, linePath, MINUTE, PART, PARTS, pointText, shown, topOf, unmeasured, valueOf,
  type Chart, type NumberKey, type Part, type Point,
} from "@/lib/performance";
import { Swatch } from "./visits-chart";

const [WIDTH, HEIGHT] = [1000, 96];

type Props = {
  chart: Chart;
  parts: ReadonlySet<Part>;
  /** The minute the box above shows. A line marks it in every chart. */
  minute?: number;
  /** A click picks the busiest minute of the point under it. */
  onPick: (minute: number) => void;
  /** Dragging across a chart asks for that stretch alone. */
  onZoom: (from: number, to: number) => void;
};

/**
 * The charts under each other on one time line. Pointing shows every number of that point, in all of them at once. They are
 * for the mouse; the box above them has buttons for the minute before and after.
 */
export function PerformanceCharts({ chart, parts, minute, onPick, onZoom }: Props) {
  const [point, setPoint] = useState<{ i: number; x: number; y: number }>();
  const [dragFrom, setDragFrom] = useState<number>();
  const tip = useRef<HTMLDivElement>(null);
  const { points } = chart;
  const share = (i: number) => `${(i / points.length) * 100}%`;
  const marked = minute === undefined ? -1 : indexOf(chart, minute);
  const pointed = point && points[point.i];
  const [first, last] = dragFrom === undefined || !point ? [0, 0] : [Math.min(dragFrom, point.i), Math.max(dragFrom, point.i)];

  // Beside the pointer, and never over the window's edge or its scrollbar, which innerWidth counts as room. It can only be measured once it is drawn.
  useLayoutEffect(() => {
    const box = tip.current;
    if (!box || !point) return;
    box.style.left = `${Math.max(6, Math.min(point.x + 18, document.documentElement.clientWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${Math.max(6, point.y + 18 + box.offsetHeight > innerHeight ? point.y - box.offsetHeight - 14 : point.y + 18)}px`;
  });

  const at = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { i: Math.max(0, Math.min(points.length - 1, Math.floor(((event.clientX - box.left) / box.width) * points.length))), x: event.clientX, y: event.clientY };
  };
  const pointer = {
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => setPoint(at(event)),
    onPointerLeave: () => dragFrom === undefined && setPoint(undefined),
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragFrom(at(event).i);
    },
    // On a phone a finger that goes up or down scrolls the page, and one that goes sideways picks a period.
    onPointerCancel: () => {
      setDragFrom(undefined);
      setPoint(undefined);
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      if (dragFrom === undefined) return;
      const { i } = at(event);
      const [start, end] = [Math.min(dragFrom, i), Math.max(dragFrom, i)];
      setDragFrom(undefined);
      // A drag over a point or two is a click that slipped.
      if (end - start > 1) onZoom(Date.parse(points[start].at), Date.parse(points[end].at) + chart.minutes * MINUTE);
      else if (!unmeasured(points[i])) onPick(Date.parse(points[i].busiest ?? points[i].at));
    },
  };

  return (
    <>
      {CHARTS.filter((each) => each.parts.some((part) => parts.has(part))).map(({ key, name, unit, parts: own }) => {
        const drawn = own.filter((part) => parts.has(part));
        const top = topOf(points, drawn, key);
        return (
          <section key={key} aria-label={name} className="mb-5.5">
            {/* The unit stands beside the heading, not in it: headings have their own typeface, whose % is hard to read. */}
            <div className="mb-2 flex flex-wrap items-baseline gap-x-2.5">
              <h2 className="font-medium">{name}</h2>
              <span className="text-sm text-ash">{unit}</span>
            </div>
            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-2.5">
              <div aria-hidden className="flex h-24 flex-col justify-between text-right text-xs text-ash tabular-nums">
                {[top, top / 2, 0].map((value) => (
                  <span key={value} className="-my-2">
                    {value.toLocaleString("en")}
                    {key === "processor" || key === "memory" ? "%" : ""}
                  </span>
                ))}
              </div>
              <div
                {...pointer}
                role="img"
                aria-label={`${name}, ${unit}. Highest: ${drawn.map((part) => `${PART[part].name} ${shown(key, highest(points, part, key))}`).join(", ")}.`}
                className="relative h-24 cursor-crosshair touch-pan-y border-b border-ivory/30 select-none"
                style={{ backgroundImage: "linear-gradient(rgb(242 237 228 / 0.1) 1px, transparent 1px)", backgroundSize: "100% 50%" }}
              >
                {marked >= 0 && <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-amber/55" style={{ left: share(marked + 0.5) }} />}
                <svg aria-hidden viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="pointer-events-none relative size-full overflow-visible">
                  {drawn.map((part) => (
                    <path key={part} d={linePath(points, part, key, top, WIDTH, HEIGHT)} fill="none" stroke={PART[part].color} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                  ))}
                </svg>
                {point && <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-ivory/60" style={{ left: share(point.i + 0.5) }} />}
                {last - first > 1 && <span aria-hidden className="pointer-events-none absolute inset-y-0 border-x border-amber bg-amber/15" style={{ left: share(first), width: share(last + 1 - first) }} />}
              </div>
            </div>
          </section>
        );
      })}

      {pointed && (
        <div ref={tip} role="status" className="pointer-events-none fixed z-10 max-w-[calc(100vw-12px)] border border-gold/35 bg-[#18181b] px-3.5 py-2.5 text-[0.8125rem] shadow-[0_10px_30px_rgb(0_0_0/0.65)]">
          <p className="mb-1.5 flex justify-between gap-3">
            <strong className="font-medium">{pointText(pointed.at, chart.minutes)}</strong>
            {chart.minutes > 1 && <span className="text-ash">highest minute of {lengthText(chart.minutes)}</span>}
          </p>
          {unmeasured(pointed) ? <p className="text-ash">Azure has no numbers for this time.</p> : <NumbersTable point={pointed} parts={PARTS.filter((part) => parts.has(part))} columns={IN_SHORT} small />}
        </div>
      )}
    </>
  );
}

const highest = (points: Point[], part: Part, key: NumberKey) => points.reduce<number | null>((most, point) => Math.max(most ?? 0, valueOf(point, part, key) ?? 0), null);

/** One line per part, one column per number. */
export function NumbersTable({ point, parts, columns, small, className = "" }: { point: Point; parts: readonly Part[]; columns: typeof IN_FULL; small?: boolean; className?: string }) {
  const cell = small ? "py-0.5 pl-4" : "border-t border-gold/15 py-1.5 pl-3";
  return (
    <table className={`border-collapse tabular-nums ${small ? "" : "w-full text-[0.9375rem]"} ${className}`}>
      <thead>
        <tr>
          <td />
          {columns.map(([key, name]) => (
            <th key={key} scope="col" className={`pl-3 text-right font-normal whitespace-nowrap text-ash ${small ? "pl-4" : "pb-1.5 text-[0.8125rem]"}`}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {parts.map((part) => (
          <tr key={part}>
            <th scope="row" className={`${cell} pl-0! text-left font-normal whitespace-nowrap`}>
              <Swatch color={PART[part].color} />
              {PART[part].name}
            </th>
            {columns.map(([key]) => (
              <td key={key} className={`${cell} text-right whitespace-nowrap`}>
                {shown(key, valueOf(point, part, key))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The same numbers the other way round, for a narrow column: one line per number, one column per part. */
export function NumbersByNumber({ point, className = "" }: { point: Point; className?: string }) {
  return (
    <table className={`w-full border-collapse text-[0.9375rem] tabular-nums ${className}`}>
      <thead>
        <tr>
          <td />
          {PARTS.map((part) => (
            <th key={part} scope="col" className="pb-1.5 pl-1.5 text-right text-[0.8125rem] font-normal whitespace-nowrap text-ash @max-[325px]:text-xs">
              {/* On most phones there is no room for it beside long answer times. The charts' legend above shows it too. */}
              <span className="@max-[360px]:hidden">
                <Swatch color={PART[part].color} />
              </span>
              {PART[part].name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {IN_FULL.map(([key, name]) => (
          <tr key={key}>
            <th scope="row" className="border-t border-gold/15 py-1.5 text-left text-sm font-normal whitespace-nowrap text-ash @max-[325px]:text-xs @max-[325px]:whitespace-normal">
              {name}
            </th>
            {PARTS.map((part) => (
              <td key={part} className="border-t border-gold/15 py-1.5 pl-1.5 text-right whitespace-nowrap @max-[325px]:text-[0.8125rem] @max-[325px]:whitespace-normal">
                {shown(key, valueOf(point, part, key))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
