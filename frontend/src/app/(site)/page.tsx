import type { Metadata } from "next";
import { CardDots } from "@/components/home/card-dots";
import { CardScroll } from "@/components/home/card-scroll";
import { Explore } from "@/components/home/explore";
import { WhatArkosIs } from "@/components/home/what-arkos-is";
import { Hero } from "@/components/hero/hero";
import { en } from "@/content/en";
import { getHomeTexts } from "@/lib/home-texts";

/** "Arkos: Built to lead", with whatever the headline is right now. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: `${en.site.title}: ${(await getHomeTexts())["hero.title"]}` } };
}

export default async function Home() {
  const texts = await getHomeTexts();
  return (
    <>
      <main id="content" className="cards">
        <Hero />
        <WhatArkosIs />
        <Explore />
      </main>
      <CardDots
        cards={[
          { id: "content", name: texts["card.hero"] || texts["hero.title"] },
          { id: "what", name: texts["card.what"] || texts["what.title"] },
          { id: "explore", name: texts["card.explore"] || texts["explore.title"] },
        ]}
      />
      <CardScroll />
    </>
  );
}
