import type { ReactNode } from "react";
import { MoreLink } from "@/components/site/more-link";
import { CircuitDivider } from "./circuit-divider";

type CardProps = { id: string; label?: string; children: ReactNode };

/** One part of the homepage. On windows with room for it, it fills the space between the header and the footer. */
export function Card({ id, label, children }: CardProps) {
  return (
    <section id={id} aria-label={label} className="relative scroll-mt-16 overflow-clip pt-10 pb-24 sm:pb-32 cards:flex cards:flex-col cards:justify-center cards:py-4 low:py-2">
      {/* On whole cards only beside the text, never behind it. */}
      <div
        aria-hidden
        className="absolute inset-0 bg-[url(/traces.svg)] bg-[position:50%_60%] bg-no-repeat opacity-30 mask-[radial-gradient(60%_60%_at_85%_60%,black,transparent)] cards:left-[calc(50%+33rem)] cards:bg-[position:100%_60%] cards:mask-[linear-gradient(to_right,transparent,black_6rem)]"
      />
      {/* On whole cards it comes in from the right, where no card has its title. */}
      <div aria-hidden className="cards:absolute cards:top-1 cards:right-0 cards:w-[min(30rem,50svh)] cards:-scale-x-100 cards:opacity-60">
        <CircuitDivider />
      </div>
      <div className="relative mx-auto mt-10 w-full max-w-6xl px-5 sm:px-8 cards:mt-0 xl:cards:pr-(--beside-dots)">{children}</div>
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
