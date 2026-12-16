import type { Metadata } from "next";
import { Explore } from "@/components/home/explore";
import { WhatArkosIs } from "@/components/home/what-arkos-is";
import { Hero } from "@/components/hero/hero";
import { en } from "@/content/en";
import { getHomeTexts } from "@/lib/home-texts";

/** "Arkos: Built to lead", with whatever the headline is right now. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: `${en.site.title}: ${(await getHomeTexts())["hero.title"]}` } };
}

export default function Home() {
  return (
    <main id="content">
      <Hero />
      <WhatArkosIs />
      <Explore />
    </main>
  );
}
