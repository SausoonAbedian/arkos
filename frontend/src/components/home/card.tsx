import type { ReactNode } from "react";
import { MoreLink } from "@/components/site/more-link";
import { CardCircuits } from "./card-circuits";
import type { CircuitName } from "./circuits";

type CardProps = { id: CircuitName; label?: string; width?: string; children: ReactNode };

const WIDTH = "max-w-6xl xl:cards:pr-(--beside-dots)";

/** One part of the homepage. On windows with room for it, it fills the space between the header and the footer. */
export function Card({ id, label, width = WIDTH, children }: CardProps) {
  return (
    <section id={id} aria-label={label} className="relative scroll-mt-16 overflow-clip pt-10 pb-24 sm:pb-32 cards:flex cards:flex-col cards:justify-center cards:py-4 low:py-2">
      <CardCircuits name={id} />
      <div className={`relative mx-auto mt-10 w-full px-5 sm:px-8 cards:mt-0 ${width}`}>{children}</div>
    </section>
  );
}

type CardTopProps = { title: string; href: string; more: string };

/** The card's title, with the way to the page that has all of it. */
export function CardTop({ title, href, more }: CardTopProps) {
  return (
    <div className="rise-on-scroll flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
      <h2 className="text-4xl leading-tight font-medium sm:text-6xl cards:lg:text-5xl">{title}</h2>
      <MoreLink href={href}>{more}</MoreLink>
    </div>
  );
}
