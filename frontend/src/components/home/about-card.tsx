import { AboutView } from "@/components/content/about-view";
import { en } from "@/content/en";
import { Card } from "./card";

/** Wider than the others, and the same on both sides, so that the crest stands in the middle of the window. */
const WIDTH = "max-w-6xl xl:cards:max-w-[min(84rem,100vw-14rem)]";

export function AboutCard() {
  return (
    <Card id="about" label={en.about.title} width={WIDTH}>
      <AboutView />
    </Card>
  );
}
