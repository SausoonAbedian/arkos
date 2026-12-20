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
import { en } from "@/content/en";
import type { ChangelogPage } from "@/lib/changelog";
import type { PublicPage } from "@/lib/content";
import { getHomeTexts } from "@/lib/home-texts";
import { getRemembered } from "@/lib/remembered";
import type { LeetCodePage, ProjectsPage } from "@/lib/tracked";

/** "Arkos: Built to lead", with whatever the headline is right now. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: `${en.site.title}: ${(await getHomeTexts())["hero.title"]}` } };
}

export default async function Home() {
  const [about, projects, leetcode, changelog] = await Promise.all([
    getRemembered<PublicPage | null>("content/about", null),
    getRemembered<ProjectsPage | null>("projects", null),
    getRemembered<LeetCodePage | null>("leetcode", null),
    getRemembered<ChangelogPage | null>("changelog", null),
  ]);
  // A card with nothing to show is left out, together with its dot.
  const cards: (CardName & { card: ReactNode })[] = [{ id: "content", name: en.nav.top, card: <Hero key="hero" /> }];
  if (about) cards.push({ id: "about", name: en.about.title, card: <AboutCard key="about" page={about} /> });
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
  if (changelog) {
    cards.push({
      id: "changelog",
      name: en.changelog.title,
      card: <ChangelogCard key="changelog" version={changelog.versions[0]} />,
    });
  }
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
