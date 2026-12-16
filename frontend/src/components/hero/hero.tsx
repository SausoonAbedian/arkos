import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { getText } from "@/content/server-text";
import { addressOf, DEFAULT_HOME } from "@/lib/home";
import { getRemembered } from "@/lib/remembered";
import crest from "./crest.png";
import { HeroStage } from "./hero-stage";
import { introScript } from "./intro";

export async function Hero() {
  const { t } = await getText();
  const { showText, primary, secondary } = await getRemembered("home", DEFAULT_HOME);
  return (
    <section className="relative -mt-16 flex min-h-svh flex-col items-center justify-center overflow-clip px-5 pt-20 pb-16 text-center">
      <script dangerouslySetInnerHTML={{ __html: introScript }} />
      <HeroStage skipLabel={t("hero.skip")}>
        {/* Centred on the crest: traces.svg puts the crest at 50% across and 35.9% down. */}
        <div
          aria-hidden
          className="still pointer-events-none absolute top-1/2 left-1/2 h-[1560px] w-[2880px] -translate-x-1/2 -translate-y-[35.9%]"
        >
          <div className="traces-around-crest h-full w-full" />
        </div>
        <Image
          src={crest}
          alt={t("hero.crest")}
          sizes="(min-width: 64rem) 46vh, 80vw"
          priority
          className="still relative h-full w-full"
        />
      </HeroStage>
      <h1 className="after-impact relative mt-5 max-w-5xl text-5xl leading-none font-medium sm:text-7xl lang-hy:text-4xl lang-hy:leading-tight sm:lang-hy:text-6xl" style={{ "--delay": "0s" }}>
        {t("hero.title")}
      </h1>
      {showText && (
        <p className="after-impact relative mt-6 max-w-xl text-lg text-ivory/85" style={{ "--delay": "0.12s" }}>
          {t("hero.text")}
        </p>
      )}
      {(primary.show || secondary.show) && (
        <div className="after-impact relative mt-9 flex flex-wrap justify-center gap-4" style={{ "--delay": "0.24s" }}>
          {primary.show && (
            <ButtonLink
              target={primary.target}
              className="cut-corners bg-linear-to-b from-hot to-amber px-7 py-3 font-medium text-ink transition-[filter] hover:brightness-110"
            >
              {t("hero.primary")}
            </ButtonLink>
          )}
          {secondary.show && (
            <ButtonLink target={secondary.target} className="px-5 py-3 text-ivory transition-colors hover:text-amber">
              {t("hero.secondary")}
            </ButtonLink>
          )}
        </div>
      )}
    </section>
  );
}

/** Sections are on this very page, so the browser goes there by itself, at once, even while the page is still starting up. */
function ButtonLink({ target, className, children }: { target: string; className: string; children: ReactNode }) {
  const address = addressOf(target);
  const Anchor = address.startsWith("#") ? "a" : Link;
  return (
    <Anchor href={address} className={className}>
      {children}
    </Anchor>
  );
}
