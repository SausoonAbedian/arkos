import Image from "next/image";
import { getHomeTexts } from "@/lib/home-texts";
import { CircuitDivider } from "./circuit-divider";
import clear from "./closeup-clear.webp";
import exact from "./closeup-exact.webp";
import responsible from "./closeup-responsible.webp";

// Close-ups of the 3D crest: the A at its head, its circuits, and the whole thing laid open.
const POINTS = [
  { number: 1, closeup: responsible },
  { number: 2, closeup: exact },
  { number: 3, closeup: clear },
] as const;

export async function WhatArkosIs() {
  const texts = await getHomeTexts();
  return (
    <section id="what" className="relative scroll-mt-16 pt-10 pb-28 sm:pb-40">
      <CircuitDivider />
      <div className="mx-auto mt-10 max-w-6xl px-5 sm:px-8">
        <h2 className="rise-on-scroll max-w-3xl text-4xl leading-tight font-medium sm:text-6xl">{texts["what.title"]}</h2>
        <p className="rise-on-scroll mt-8 max-w-2xl text-xl leading-relaxed text-ivory/85">{texts["what.text"]}</p>
        <ul className="mt-16 grid gap-14 md:grid-cols-3 md:gap-8">
          {POINTS.map(({ number, closeup }) => (
            <li key={number} className="rise-on-scroll">
              <Image
                src={closeup}
                alt=""
                sizes="(min-width: 72rem) 22rem, (min-width: 48rem) 30vw, 92vw"
                className="cut-corners aspect-4/3 w-full object-cover mask-[linear-gradient(black_55%,transparent)]"
              />
              <h3 className="mt-3 text-2xl font-medium">{texts[`what.${number}.title`]}</h3>
              <p className="mt-3 leading-relaxed text-ash">{texts[`what.${number}.text`]}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
