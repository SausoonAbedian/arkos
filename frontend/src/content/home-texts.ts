/**
 * The homepage's texts and the site's description. All of them can be changed in Admin under Homepage; what is here
 * is what shows until then.
 */
export const HOME_TEXTS = {
  "hero.title": "Built to lead",
  "hero.text": "Arkos is where Sausoon Abedian designs and builds software: precise in the work, clear in the explanation.",
  "hero.primary": "See the projects",
  "hero.secondary": "About Arkos",

  "what.title": "What Arkos is",
  "what.text":
    "The name stands for a strong leader: someone who makes the decision, does the work to an exact standard and brings others along. Arkos holds its software to the same three things.",
  "what.1.title": "It takes responsibility",
  "what.1.text": "One person answers for every decision, from the first sketch to the running system.",
  "what.2.title": "It is exact",
  "what.2.text": "Nothing is released until its tests and security checks pass. This site is built that way too.",
  "what.3.title": "It explains itself",
  "what.3.text": "Good engineering can be put in plain words. If it can't be explained, it isn't finished.",

  "explore.title": "See for yourself",
  "page.about.summary": "Who is behind Arkos, and why it exists.",
  "page.resume.summary": "A career as a timeline, to explore or download.",
  "page.projects.summary": "Selected code, straight from GitHub.",
  "page.leetcode.summary": "Every problem solved, and how hard it was.",

  // The cards' names beside the dots. An empty one follows the card's title.
  "card.hero": "",
  "card.what": "",
  "card.explore": "",

  "site.description": "Arkos is where Sausoon Abedian designs and builds software: precise in the work, clear in the explanation.",
} as const;

export type HomeText = keyof typeof HOME_TEXTS;
export type HomeTexts = Record<HomeText, string>;
