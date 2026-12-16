/** Every word on the public pages, in one place so it can be translated. */
export const en = {
  site: {
    title: "Arkos",
    description: "Arkos is where Sausoon Abedian designs and builds software: precise in the work, clear in the explanation.",
  },
  nav: {
    label: "Main",
    home: "Arkos, home",
    open: "Menu",
    skipToContent: "Skip to content",
    pages: [
      { href: "/about", label: "About", summary: "Who is behind Arkos, and why it exists." },
      { href: "/resume", label: "Resume", summary: "A career as a timeline, to explore or download." },
      { href: "/projects", label: "Projects", summary: "Selected code, straight from GitHub." },
      { href: "/leetcode", label: "LeetCode", summary: "Every problem solved, and how hard it was." },
    ],
  },
  hero: {
    crest: "The Arkos crest: a gold shield of circuits with a glowing letter A",
    title: "Built to lead",
    text: "Arkos is where Sausoon Abedian designs and builds software: precise in the work, clear in the explanation.",
    primary: { href: "/projects", label: "See the projects" },
    secondary: { href: "/about", label: "About Arkos" },
    skipIntro: "Skip intro",
  },
  what: {
    title: "What Arkos is",
    text: "The name stands for a strong leader: someone who makes the decision, does the work to an exact standard and brings others along. Arkos holds its software to the same three things.",
    principles: [
      { title: "It takes responsibility", text: "One person answers for every decision, from the first sketch to the running system." },
      { title: "It is exact", text: "Nothing is released until its tests and security checks pass. This site is built that way too." },
      { title: "It explains itself", text: "Good engineering can be put in plain words. If it can't be explained, it isn't finished." },
    ],
  },
  explore: { title: "See for yourself" },
  soon: "This page is being built.",
  resume: {
    untitled: "Resume",
    present: "Present",
    download: "Download",
    formats: { pdf: "PDF", docx: "Word", md: "Markdown" },
    filter: "Show work that used",
    work: (count: number) => (count === 1 ? "One piece of work" : `${count} pieces of work`),
  },
  about: { contact: "Get in touch" },
  error: { title: "This page can't load right now", retry: "Try again" },
  footer: { copyright: "© 2026 Sausoon Abedian. All rights reserved." },
} as const;
