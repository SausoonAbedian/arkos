/** The site's pages, in menu order. Their names are the texts "page.about" and so on. */
export const PAGES = ["about", "resume", "projects", "leetcode"] as const;
export type PageName = (typeof PAGES)[number];
