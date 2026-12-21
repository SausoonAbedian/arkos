"use client";

import { useEffect, useRef } from "react";
import { growCircuits, type Box, type CircuitName, type Circuits } from "./circuits";

/** How long the circuits take to appear on the whole card, and to fade away again, in seconds. */
const ENTER = 3.5;
const LEAVE = 0.45;
/** Left empty at the top and the bottom. Where a card starts between two rows of the screen's pixels, browsers don't fade
 *  its first row, which would show as a thin line. */
const EDGE = 2;
/** Once they are there only a few pulses move, so fewer frames do. */
const CALM_MS = 30;

/** The parts of the card its circuits start from. Where they are, not where an animation has them at the moment. */
function startsOf(card: HTMLElement): Box[] {
  return [...card.querySelectorAll<HTMLElement>("[data-circuits-start]")].map((part) => {
    let left = 0;
    let top = 0;
    for (let at: HTMLElement | null = part; at && at !== card; at = at.offsetParent as HTMLElement | null) {
      left += at.offsetLeft;
      top += at.offsetTop;
    }
    return { left, top, width: part.offsetWidth, height: part.offsetHeight };
  });
}

/** The circuits behind a card. They appear softly as it comes into the window, and rest when it's out of view. */
export function CardCircuits({ name }: { name: CircuitName }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const card = canvas.parentElement!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let circuits: Circuits | undefined;
    /** From 0, none, to 1, all there. */
    let shown = still ? 1 : 0;
    /** Goes down to 0 when the card is left, and only then they start over. */
    let opacity = 1;
    let time = 0;
    let inView = false;
    let frame = 0;
    let last = 0;

    const paint = () => {
      const scale = canvas.width / canvas.clientWidth;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      circuits?.draw(ctx, shown * circuits.length, time);
      for (const top of [0, canvas.clientHeight - EDGE]) ctx.clearRect(0, top, canvas.clientWidth, EDGE);
    };

    const step = (now: number) => {
      frame = inView || shown > 0 ? requestAnimationFrame(step) : 0;
      if (inView && shown === 1 && opacity === 1 && now - last < CALM_MS) return;
      const passed = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += passed;
      opacity = Math.min(1, Math.max(0, opacity + (inView ? passed : -passed) / LEAVE));
      if (inView) shown = Math.min(1, shown + passed / ENTER);
      else if (opacity === 0) shown = 0;
      canvas.style.opacity = `${opacity}`;
      paint();
    };

    const sizes = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = canvas;
      if (!clientWidth || !clientHeight) return;
      const scale = Math.min(devicePixelRatio, 2);
      canvas.width = Math.round(clientWidth * scale);
      canvas.height = Math.round(clientHeight * scale);
      circuits = growCircuits(name, clientWidth, clientHeight, startsOf(card));
      if (shown > 0) paint();
    });
    for (const part of [canvas, ...card.querySelectorAll("[data-circuits-start]")]) sizes.observe(part);

    const view = new IntersectionObserver(
      (entries) => {
        // The newest word counts. Two can arrive together, "out of view" and then "in view", when the page is busy.
        inView = entries.at(-1)!.isIntersecting;
        if (inView && !frame) {
          last = performance.now();
          frame = requestAnimationFrame(step);
        }
      },
      { rootMargin: "-25% 0px" },
    );
    if (!still) view.observe(canvas);

    return () => {
      sizes.disconnect();
      view.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [name]);

  return <canvas ref={ref} aria-hidden className="card-circuits pointer-events-none absolute inset-0 size-full" />;
}
