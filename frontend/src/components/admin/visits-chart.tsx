import { useLayoutEffect, useRef, useState } from "react";
import { countryName, niceTop, percent, type Stack } from "@/lib/visits";

/** A part this tall, in a chart of the lower height, gets a thin line that sets it off from the part below. */
const LOWER_HEIGHT = 220;

type Point = { bar: number; x: number; y: number };

/**
 * The counts over time, each bar split by country. Pointing at a bar, or moving along with the arrow keys, shows its countries.
 * A country that is pointed at in the filter panel is the only one left lit.
 */
export function VisitsChart({ stacks, colorOf, lit, what }: { stacks: Stack[]; colorOf: (country: string) => string; lit?: string; what: string }) {
  const [point, setPoint] = useState<Point>();
  const tip = useRef<HTMLDivElement>(null);
  const top = niceTop(Math.max(0, ...stacks.map(({ total }) => total)));
  const shown = point && stacks[point.bar];

  // Beside the pointer, and never over the window's edge or its scrollbar, which innerWidth counts as room. It can only be measured once it is drawn.
  useLayoutEffect(() => {
    const box = tip.current;
    if (!box || !point) return;
    box.style.left = `${Math.max(6, Math.min(point.x + 16, document.documentElement.clientWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${Math.max(6, Math.min(point.y + 16, innerHeight - box.offsetHeight - 8))}px`;
  });

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
      <div aria-hidden className="flex h-55 flex-col justify-between text-right text-xs text-ash tabular-nums min-[761px]:h-100">
        {[top, top / 2, 0].map((value) => (
          <span key={value} className="-my-2">
            {value.toLocaleString("en")}
          </span>
        ))}
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${what} over time`}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, stacks.length - 1)}
        aria-valuenow={point?.bar ?? 0}
        aria-valuetext={shown ? `${shown.label}: ${shown.total}${shown.parts.map(({ name, count }) => `, ${countryName(name)} ${count}`).join("")}` : "Use the arrow keys to go through the bars"}
        onKeyDown={(event) => {
          const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
          if (!step || stacks.length === 0) return;
          event.preventDefault();
          const bar = Math.min(stacks.length - 1, Math.max(0, (point?.bar ?? (step > 0 ? -1 : stacks.length)) + step));
          const column = event.currentTarget.children[bar].getBoundingClientRect();
          setPoint({ bar, x: column.left + column.width / 2, y: column.top + 24 });
        }}
        onBlur={() => setPoint(undefined)}
        // A finger leaves with every tap, and what it tapped stays shown until the next one or a scroll.
        onPointerLeave={(event) => event.pointerType !== "touch" && setPoint(undefined)}
        onPointerCancel={() => setPoint(undefined)}
        className="flex h-55 items-stretch border-b border-ivory/30 bg-[linear-gradient(to_bottom,rgb(242_237_228/0.1)_1px,transparent_1px)] bg-[length:100%_50%] outline-offset-2 min-[761px]:h-100"
      >
        {stacks.map(({ key, parts }, bar) => (
          // The whole column reacts, not only the bar in it.
          <div
            key={key}
            onPointerDown={(event) => setPoint({ bar, x: event.clientX, y: event.clientY })}
            onPointerMove={(event) => setPoint({ bar, x: event.clientX, y: event.clientY })}
            className={`flex min-w-0 flex-1 flex-col-reverse items-center px-px ${point?.bar === bar ? "bg-ivory/7" : ""}`}
          >
            {parts.map(({ name, count }, i) => (
              <div
                key={name}
                className={`w-full max-w-6 shrink-0 transition-opacity ${i === parts.length - 1 ? "rounded-t-[4px]" : ""} ${i > 0 && (count / top) * LOWER_HEIGHT > 4 ? "border-t-[1.5px] border-ink" : ""}`}
                style={{ height: `max(1px, ${(count / top) * 100}%)`, background: colorOf(name), opacity: lit && lit !== name ? 0.16 : 1 }}
              />
            ))}
          </div>
        ))}
      </div>
      <div aria-hidden className="col-start-2 mt-1.5 flex justify-between text-xs text-ash">
        <span>{stacks[0]?.label}</span>
        {stacks.length > 1 && <span>{stacks.at(-1)?.label}</span>}
      </div>

      {shown && (
        <div ref={tip} className="pointer-events-none fixed z-10 max-w-[calc(100vw-12px)] border border-gold/40 bg-[#18181b] px-3.5 py-2.5 text-[0.8125rem] shadow-[0_10px_30px_rgb(0_0_0/0.65)]">
          <div className="mb-1.5 flex justify-between gap-3">
            <span className="text-ash">{shown.label}</span>
            <strong className="tabular-nums">{shown.total.toLocaleString("en")}</strong>
          </div>
          <div className={shown.parts.length > 10 ? "columns-2 gap-6.5" : ""}>
            {[...shown.parts]
              .sort((one, other) => other.count - one.count)
              .map(({ name, count }) => (
                <div key={name} className="flex break-inside-avoid justify-between gap-3 tabular-nums">
                  <span className="flex-1 whitespace-nowrap">
                    <Swatch color={colorOf(name)} />
                    {countryName(name)}
                  </span>
                  <span>{count.toLocaleString("en")}</span>
                  <span className="w-8.5 text-right text-ash">{percent(count, shown.total)}</span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function Swatch({ color }: { color: string }) {
  return <span aria-hidden className="mr-2 inline-block size-2.5 rounded-[3px]" style={{ background: color }} />;
}
