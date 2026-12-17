import { en } from "@/content/en";

/** What the top of the homepage shows. Its words are in src/content/home-texts.ts. */
export type HomeButton = { show: boolean; target: string };
export type HomeSettings = { showText: boolean; primary: HomeButton; secondary: HomeButton };

/** The same as HomeSettings.cs in the backend. The menu and the list further down already lead to every page. */
export const DEFAULT_HOME: HomeSettings = {
  showText: true,
  primary: { show: false, target: "projects" },
  secondary: { show: false, target: "about" },
};

/** The homepage's sections that a button can lead to. Each one has its name as its id. */
export const HOME_SECTIONS = ["what", "explore"] as const;

/** The address behind a button's target: a page, or a section further down the homepage. */
export function addressOf(target: string): string {
  if (en.nav.pages.some(({ name }) => name === target)) return `/${target}`;
  return HOME_SECTIONS.some((section) => section === target) ? `#${target}` : "/";
}
