"use client";

import { useState } from "react";
import { niceTop, type Bar } from "@/lib/visits";

const HEIGHT = 220;

/** Page views over time. Pointing at a bar, or moving along with the arrow keys, shows its numbers. */
export function DayChart({ bars }: { bars: Bar[] }) {
  const [active, setActive] = useState<number>();
  const top = niceTop(Math.max(...bars.map(({ count }) => count)));
  const shown = active !== undefined ? bars[active] : undefined;
  const total = bars.reduce((sum, { count }) => sum + count, 0);
  return (
    <figure>
      <figcaption className="flex min-h-12 flex-wrap items-baseline gap-x-3" aria-live="polite">
        <span className="font-display text-4xl">{(shown ? shown.count : total).toLocaleString("en")}</span>
        <span className="text-ash">{shown ? shown.label : "page views in this period"}</span>
      </figcaption>
      <div className="mt-4 grid grid-cols-[auto_1fr] gap-x-3">
        <div aria-hidden className="flex flex-col justify-between text-right text-xs text-ash tabular-nums" style={{ height: HEIGHT }}>
          {[top, top / 2, 0].map((value) => (
            <span key={value} className="-my-2">
              {value.toLocaleString("en")}
            </span>
          ))}
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Page views over time"
          aria-valuemin={0}
          aria-valuemax={bars.length - 1}
          aria-valuenow={active ?? 0}
          aria-valuetext={shown ? `${shown.label}: ${shown.count}` : `${total} page views in all`}
          onKeyDown={(event) => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
            if (!step) return;
            event.preventDefault();
            setActive((current) => Math.min(bars.length - 1, Math.max(0, (current ?? (step > 0 ? -1 : bars.length)) + step)));
          }}
          onBlur={() => setActive(undefined)}
          onPointerLeave={() => setActive(undefined)}
          className="relative flex items-stretch border-b border-ivory/30 bg-[linear-gradient(to_bottom,rgb(242_237_228/0.1)_1px,transparent_1px)] bg-[length:100%_50%]"
          style={{ height: HEIGHT }}
        >
          {bars.map(({ label, count }, i) => (
            // The whole column reacts, not only the bar in it.
            <div key={label} onPointerEnter={() => setActive(i)} className="flex min-w-0 flex-1 items-end justify-center px-px">
              <div
                className={`w-full max-w-6 rounded-t-[4px] transition-opacity ${active !== undefined && active !== i ? "opacity-45" : ""} ${count > 0 ? "min-h-0.5" : ""}`}
                style={{ height: `${(count / top) * 100}%`, background: "#d4902f" }}
              />
            </div>
          ))}
        </div>
        <div aria-hidden className="col-start-2 mt-2 flex justify-between text-xs text-ash">
          <span>{bars[0]?.label}</span>
          {bars.length > 1 && <span>{bars.at(-1)?.label}</span>}
        </div>
      </div>
    </figure>
  );
}
