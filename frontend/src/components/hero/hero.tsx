import Image from "next/image";
import { en } from "@/content/en";
import { getHomeTexts } from "@/lib/home-texts";
import crest from "./crest.png";
import { HeroStage } from "./hero-stage";
import { introScript } from "./intro";

export async function Hero() {
  const texts = await getHomeTexts();
  return (
    <section className="relative -mt-(--header) flex min-h-svh flex-col items-center justify-center overflow-clip px-5 pt-20 pb-24 text-center md:pb-[calc(var(--footer)+0.5rem)]">
      {/* Fixed code from intro.ts, with nothing from outside in it. */}
      {/* nosemgrep: scripts.raw-html */}
      <script dangerouslySetInnerHTML={{ __html: introScript }} />
      <HeroStage skipLabel={en.hero.skipIntro}>
        {/* Centred on the crest: traces.svg puts the crest at 50% across and 35.9% down. */}
        <div
          aria-hidden
          className="still pointer-events-none absolute top-1/2 left-1/2 h-[1560px] w-[2880px] -translate-x-1/2 -translate-y-[35.9%]"
        >
          <div className="traces-around-crest h-full w-full" />
        </div>
        <Image
          src={crest}
          alt={en.hero.crest}
          sizes="(min-width: 64rem) 46vh, 80vw"
          priority
          className="still relative h-full w-full"
        />
      </HeroStage>
      {/* Where the page scrolls normally, as on phones, the circuits fade out before the next part. The live crest's already do. */}
      <div aria-hidden className="still pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-linear-to-b from-transparent to-ink cards:hidden" />
      <h1 className="after-impact relative mt-5 max-w-5xl text-5xl leading-none font-medium sm:text-7xl" style={{ "--delay": "0s" }}>
        {texts["hero.title"]}
      </h1>
      <p className="after-impact relative mt-6 max-w-xl text-lg text-ivory/85" style={{ "--delay": "0.12s" }}>
        {texts["hero.text"]}
      </p>
    </section>
  );
}
