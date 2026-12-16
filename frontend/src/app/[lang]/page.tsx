import type { Metadata } from "next";
import { Explore } from "@/components/home/explore";
import { WhatArkosIs } from "@/components/home/what-arkos-is";
import { Hero } from "@/components/hero/hero";
import { getText } from "@/content/server-text";

/** "Arkos: Built to lead", with whatever the headline is right now. */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getText();
  return { title: { absolute: `${t("site.title")}: ${t("hero.title")}` } };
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
