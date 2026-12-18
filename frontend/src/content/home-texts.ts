/** The homepage's texts. They can be changed in Admin under Homepage; what is here is what shows until then. */
export const HOME_TEXTS = {
  "hero.title": "Built to lead",
  "hero.text": "Arkos is where Sausoon Abedian designs and builds software: precise in the work, clear in the explanation.",
} as const;

export type HomeText = keyof typeof HOME_TEXTS;
export type HomeTexts = Record<HomeText, string>;
