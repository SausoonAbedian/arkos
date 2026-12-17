"use client";

import { useEffect } from "react";
import { introIsPlaying } from "@/components/hero/intro";

/** Events closer together than this belong to one turn of the wheel or one swipe. */
const SAME_GESTURE_MS = 150;
/** Ignores the next events at least this long, while the page is on its way to the next card. */
const GLIDE_MS = 600;
/** A fading swipe sends ever smaller steps. Steps that stay this big come from a wheel that keeps turning. */
const STILL_TURNING = 50;

/** The card after or before the one in view, or nothing where the browser should scroll by itself. */
function nextCard(direction: 1 | -1): Element | undefined {
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement);
  const top = parseFloat(scrollPaddingTop);
  const bottom = innerHeight - parseFloat(scrollPaddingBottom);
  const cards = [...document.querySelectorAll(".cards > section")].map((card) => {
    const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(card);
    const box = card.getBoundingClientRect();
    return { card, start: box.top - parseFloat(scrollMarginTop) - top, end: box.bottom + parseFloat(scrollMarginBottom) - bottom };
  });
  const current = cards.findLastIndex(({ start }) => start <= 2);
  if (current < 0) return undefined;
  // A card that doesn't fit the window is read to its end first.
  const { start, end } = cards[current];
  if (direction > 0 ? end > 2 : start < -2) return undefined;
  return cards[current + direction]?.card;
}

/**
 * One turn of the wheel or one swipe moves the homepage by one whole card. globals.css decides where cards rest, and
 * on which windows; by itself the browser would return to the same card after a single step of the wheel.
 */
export function CardScroll() {
  useEffect(() => {
    const root = document.documentElement;
    let lastTime = -Infinity;
    let lastSize = 0;
    let busyUntil = 0;

    const onWheel = (event: WheelEvent) => {
      const size = Math.abs(event.deltaY);
      // Zooming, scrolling sideways, or a window where the page scrolls normally.
      if (event.ctrlKey || event.shiftKey || size <= Math.abs(event.deltaX)) return;
      if (getComputedStyle(root).scrollSnapType === "none") return;

      const now = performance.now();
      const isNew = now - lastTime > SAME_GESTURE_MS || (size >= STILL_TURNING && size >= lastSize);
      lastTime = now;
      lastSize = size;

      // The first turn skips the opening animation, and stays to show what it was hiding.
      if (introIsPlaying()) busyUntil = now + GLIDE_MS;
      if (now < busyUntil) return event.preventDefault();

      const card = nextCard(event.deltaY > 0 ? 1 : -1);
      if (!card) return;
      event.preventDefault();
      if (!isNew) return;
      busyUntil = now + GLIDE_MS;
      card.scrollIntoView({ behavior: "smooth" });
    };

    // Before the opening animation's own listener, which ends it.
    addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => removeEventListener("wheel", onWheel, { capture: true });
  }, []);

  return null;
}
