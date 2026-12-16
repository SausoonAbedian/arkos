import { Explore } from "@/components/home/explore";
import { WhatArkosIs } from "@/components/home/what-arkos-is";
import { Hero } from "@/components/hero/hero";

export default function Home() {
  return (
    <main id="content">
      <Hero />
      <WhatArkosIs />
      <Explore />
    </main>
  );
}
