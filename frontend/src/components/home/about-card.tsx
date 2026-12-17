import { AboutView } from "@/components/content/about-view";
import { en } from "@/content/en";
import type { PublicPage } from "@/lib/content";
import { Card } from "./card";

export function AboutCard({ page }: { page: PublicPage }) {
  return (
    <Card id="about" label={en.about.title}>
      <AboutView page={page} />
    </Card>
  );
}
