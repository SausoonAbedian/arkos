import Image from "next/image";
import type { ReactNode } from "react";
import crest from "@/components/hero/crest.png";
import shapes from "@/components/hero/crest-shapes.json";
import { MoreLink } from "@/components/site/more-link";
import { en } from "@/content/en";
import { site } from "@/content/site";
import { Prose } from "./parts";

/** Straight edges on both sides. Only long words break, so narrow columns don't get wide gaps. Phones have neither. */
const JUSTIFIED = "text-pretty sm:text-justify sm:hyphens-auto [hyphenate-limit-chars:8_4_4]";

/**
 * About, for one card of the homepage: the crest in the middle, and around it four plates with Arkos, the person and two
 * short sections. The plates run on behind the crest, which cuts its own shape out of them, so texts of any length fit.
 * On tablets the crest stands above them, and on phones between the first two.
 */
export function AboutView() {
  const { arkos, person, left, right } = site.about;
  return (
    <div className="about-plates" data-circuits-start>
      <Crest />
      <Plate words={arkos} side="left" isMain />
      <Plate words={person} side="right" isMain>
        <p className="mt-auto pt-3 max-sm:*:gap-3 max-sm:*:text-base max-sm:[&_svg]:w-9 lg:*:text-base low:pt-1">
          <MoreLink href="/resume">{en.about.more}</MoreLink>
        </p>
      </Plate>
      <Plate words={left} side="left" />
      <Plate words={right} side="right" />
    </div>
  );
}

/**
 * The crest with a dark gap and a thin gold line around it. Its square picture is larger than the shield and lies over
 * the plates' inner edges, so it lets clicks through to the texts and the link underneath.
 */
function Crest() {
  return (
    <div aria-hidden className="about-crest pointer-events-none rise-on-scroll">
      <div className="about-crest-glow" />
      <svg viewBox="0 0 400 400" className="absolute inset-0 size-full overflow-visible" strokeLinejoin="round">
        <path d={shapes.shield} fill="var(--color-ink)" stroke="var(--color-gold)" strokeWidth="27" />
        <path d={shapes.shield} fill="none" stroke="var(--color-ink)" strokeWidth="24" />
      </svg>
      <Image src={crest} alt="" sizes="(min-width: 64rem) 38rem, 24rem" className="relative size-full" />
    </div>
  );
}

type Words = { title: string; role?: string; text: string };
type PlateProps = { words: Words; side: "left" | "right"; isMain?: boolean; children?: ReactNode };

function Plate({ words: { title, role, text }, side, isMain = false, children }: PlateProps) {
  return (
    <div className="about-plate rise-on-scroll" data-side={side} data-main={isMain || undefined}>
      <div className="plate-edge">
        <div className="plate-face">
          <h2 className={isMain ? "metal-text text-3xl leading-tight font-semibold lg:text-[clamp(1.625rem,1.85vw,2.25rem)]" : "text-xl leading-tight font-medium sm:text-2xl low:text-xl"}>{title}</h2>
          {role && <p className="mt-1 text-sm tracking-[0.16em] text-amber uppercase low:mt-0.5 low:text-xs">{role}</p>}
          <Prose text={text} className={`text-ivory/85 lg:text-[0.9375rem] lg:leading-normal low:space-y-1.5 low:leading-[1.42] ${isMain ? "mt-4 low:mt-2" : "mt-2 max-sm:text-sm max-sm:leading-normal low:mt-1"} ${JUSTIFIED}`} />
          {children}
        </div>
      </div>
    </div>
  );
}
