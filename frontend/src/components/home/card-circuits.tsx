"use client";

import { useEffect, useRef } from "react";
import { growCircuits, type Box, type CircuitName, type Circuits } from "./circuits";

/** How long the electricity takes to reach the whole card, and to go out again, in seconds. */
const ENTER = 2;
const LEAVE = 0.45;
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

/** The circuits behind a card. They charge up as it comes into the window, a little before the texts, and rest when it's out of view. */
export function CardCircuits({ name }: { name: CircuitName }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const card = canvas.parentElement!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let circuits: Circuits | undefined;
    /** From 0, all dark, to 1, all charged. */
    let shown = still ? 1 : 0;
    let time = 0;
    let inView = false;
    let frame = 0;
    let last = 0;

    const paint = () => {
      const scale = canvas.width / canvas.clientWidth;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      circuits?.draw(ctx, shown * circuits.length, time);
    };

    const step = (now: number) => {
      frame = inView || shown > 0 ? requestAnimationFrame(step) : 0;
      if (inView && shown === 1 && now - last < CALM_MS) return;
      const passed = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += passed;
      shown = Math.min(1, Math.max(0, shown + (inView ? passed / ENTER : -passed / LEAVE)));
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
      ([entry]) => {
        inView = entry.isIntersecting;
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
