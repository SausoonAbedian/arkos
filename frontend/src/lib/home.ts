import { PAGES } from "@/components/site/pages";

/** What the top of the homepage shows, in every language. Its words are texts: see src/content. */
export type HomeButton = { show: boolean; target: string };
export type HomeSettings = { showText: boolean; primary: HomeButton; secondary: HomeButton };

export const DEFAULT_HOME: HomeSettings = {
  showText: true,
  primary: { show: true, target: "projects" },
  secondary: { show: true, target: "about" },
};

/** The homepage's sections that a button can lead to. Each one has its name as its id. */
export const HOME_SECTIONS = ["what", "explore"] as const;

/** The address behind a button's target: a page, or a section further down the homepage. */
export function addressOf(target: string): string {
  if (PAGES.some((page) => page === target)) return `/${target}`;
  return HOME_SECTIONS.some((section) => section === target) ? `/#${target}` : "/";
}
