"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { en } from "@/content/en";

export type CardName = { id: string; name: string };

/**
 * One dot per card at the right edge, which brings the page there. The card in view shows its name, the others when
 * pointed at. On narrower windows there is no room beside the card, so there all of them wait for the pointer.
 */
export function CardDots({ cards }: { cards: CardName[] }) {
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const sections = [...document.querySelectorAll(".cards > section")];
    // The card that crosses the middle of the window.
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.find(({ isIntersecting }) => isIntersecting);
        if (!entry) return;
        const index = sections.indexOf(entry.target);
        setCurrent(index);
        // Starts the transitions in globals.css.
        sections.forEach((section, i) => section.setAttribute("data-card", i < index ? "before" : i > index ? "after" : "current"));
      },
      { rootMargin: "-50% 0px" },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  const go = (event: MouseEvent, index: number) => {
    if (event.ctrlKey || event.shiftKey || event.metaKey) return;
    // Keeps the address as it is: with a card in it, a refresh would go there instead of playing the opening.
    event.preventDefault();
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelectorAll(".cards > section")[index]?.scrollIntoView({ behavior: calm ? "instant" : "smooth" });
  };

  return (
    <nav
      aria-label={en.nav.cards}
      className="after-impact pointer-events-none fixed top-(--header) right-1 bottom-(--footer) z-10 hidden items-center min-[100rem]:right-5 cards:flex"
    >
      <ul className="flex flex-col items-end gap-1.5">
        {cards.map(({ id, name }, index) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={index === current || undefined}
              onClick={(event) => go(event, index)}
              className="group pointer-events-auto flex h-10 items-center rounded-full border border-transparent px-2 transition-colors duration-300 hover:border-gold/40 hover:bg-ink focus-visible:border-gold/40 focus-visible:bg-ink xl:aria-[current]:border-gold/40 xl:aria-[current]:bg-ink"
            >
              <span className="grid grid-cols-[0fr] transition-[grid-template-columns] duration-300 ease-out group-hover:grid-cols-[1fr] group-focus-visible:grid-cols-[1fr] xl:group-aria-[current]:grid-cols-[1fr]">
                <span className="overflow-hidden">
                  <span className="block max-w-45 truncate pr-3 pl-2 font-display text-base text-ivory">{name}</span>
                </span>
              </span>
              <span className="size-4 rounded-full border-2 border-gold bg-ink transition-[background-color,box-shadow,scale] duration-300 group-hover:bg-gold group-aria-[current]:scale-125 group-aria-[current]:border-amber group-aria-[current]:bg-amber group-aria-[current]:shadow-[0_0_12px_rgb(255_201_104/0.7)]" />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
