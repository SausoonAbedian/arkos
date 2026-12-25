import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AboutCard } from "@/components/home/about-card";
import { CardDots, type CardName } from "@/components/home/card-dots";
import { CardScroll } from "@/components/home/card-scroll";
import { ChangelogCard } from "@/components/home/changelog-card";
import { LeetCodeCard } from "@/components/home/leetcode-card";
import { ProjectsCard } from "@/components/home/projects-card";
import { Hero } from "@/components/hero/hero";
import { Arrive } from "@/components/site/arrive";
import { CHANGELOG } from "@/content/changelog";
import { en } from "@/content/en";
import { site } from "@/content/site";
import { getRemembered } from "@/lib/remembered";
import type { LeetCodePage, ProjectsPage } from "@/lib/tracked";

export const metadata: Metadata = { title: { absolute: `${en.site.title}: ${site.headline}` } };

export default async function Home() {
  const [projects, leetcode] = await Promise.all([getRemembered<ProjectsPage>("projects"), getRemembered<LeetCodePage>("leetcode")]);
  const cards: (CardName & { card: ReactNode })[] = [
    { id: "content", name: en.nav.top, card: <Hero key="hero" /> },
    { id: "about", name: en.about.title, card: <AboutCard key="about" /> },
  ];
  // What comes from GitHub and LeetCode can be missing. Its card is then left out, together with its dot.
  if (projects?.projects.length) {
    cards.push({
      id: "projects",
      name: en.projects.title,
      card: <ProjectsCard key="projects" page={projects} />,
    });
  }
  if (leetcode) {
    cards.push({
      id: "leetcode",
      name: en.leetcode.title,
      card: <LeetCodeCard key="leetcode" page={leetcode} />,
    });
  }
  cards.push({
    id: "changelog",
    name: en.changelog.title,
    card: <ChangelogCard key="changelog" version={CHANGELOG[0]} />,
  });
  return (
    <>
      <main id="content" className="cards">
        {cards.map(({ card }) => card)}
      </main>
      <CardDots cards={cards.map(({ id, name }) => ({ id, name }))} />
      <CardScroll />
      <Arrive forget />
    </>
  );
}
