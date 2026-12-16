import Image from "next/image";
import { getText } from "@/content/server-text";
import { CircuitDivider } from "./circuit-divider";
import clear from "./closeup-clear.webp";
import exact from "./closeup-exact.webp";
import responsible from "./closeup-responsible.webp";

// Close-ups of the 3D crest: the A at its head, its circuits, and the whole thing laid open.
const PRINCIPLES = [
  { closeup: responsible, title: "what.1.title", text: "what.1.text" },
  { closeup: exact, title: "what.2.title", text: "what.2.text" },
  { closeup: clear, title: "what.3.title", text: "what.3.text" },
] as const;

export async function WhatArkosIs() {
  const { t } = await getText();
  return (
    <section id="what" className="relative scroll-mt-16 pt-10 pb-28 sm:pb-40">
      <CircuitDivider />
      <div className="mx-auto mt-10 max-w-6xl px-5 sm:px-8">
        <h2 className="rise-on-scroll max-w-3xl text-4xl leading-tight font-medium sm:text-6xl">{t("what.title")}</h2>
        <p className="rise-on-scroll mt-8 max-w-2xl text-xl leading-relaxed text-ivory/85">{t("what.text")}</p>
        <ul className="mt-16 grid gap-14 md:grid-cols-3 md:gap-8">
          {PRINCIPLES.map(({ closeup, title, text }) => (
            <li key={title} className="rise-on-scroll">
              <Image
                src={closeup}
                alt=""
                sizes="(min-width: 72rem) 22rem, (min-width: 48rem) 30vw, 92vw"
                className="cut-corners aspect-4/3 w-full object-cover mask-[linear-gradient(black_55%,transparent)]"
              />
              <h3 className="mt-3 text-2xl font-medium">{t(title)}</h3>
              <p className="mt-3 leading-relaxed text-ash">{t(text)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
