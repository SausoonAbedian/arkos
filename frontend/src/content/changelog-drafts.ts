import type { ChangeKind } from "@/lib/changelog";

/** A note as it is drafted for a release. Admin's Changelog tab offers to add it; its owner corrects it there and publishes it. */
export type DraftedNote = {
  number: string;
  /** "2026-12-19", or null until the day it goes live: a version without a date stays off the site. */
  date: string | null;
  summary: string;
  changes: [kind: ChangeKind, about: string, text: string][];
};

/**
 * The drafted notes, the newest first. A release adds its note here, so that it reaches Admin on every copy of the
 * site without anyone typing it twice. Notes are for visitors: what they can see or use, in plain words.
 */
export const DRAFTED_NOTES: DraftedNote[] = [
  {
    number: "1.1.0",
    date: null,
    summary: "A changelog, a privacy page, and a safer site.",
    changes: [
      ["new", "Changelog", "This page, and a card on the homepage with the latest changes."],
      ["new", "Privacy", "A page that says what Arkos counts about a visit and what it never saves, with a short notice when you arrive."],
      ["fixed", "Resume", "The golden line now follows you all the way down the page."],
      ["changed", "Security", "The whole site was reviewed for weak spots, and browsers now always use a secure connection to arkos.am."],
      ["changed", "Visit counts", "Visits are now counted by the hour, still without saving who you are."],
      ["new", "Backups", "Everything on the site is now backed up every day, locked so that only its owner can open it."],
    ],
  },
  {
    number: "1.0.0",
    date: "2026-12-19",
    summary: "The first release of arkos.am",
    changes: [
      ["new", "Homepage", "An opening animation of the Arkos crest, then cards for About, Projects and LeetCode. Works on computers and phones."],
      ["new", "About", "What Arkos is and who is behind it."],
      ["new", "Resume", "Readable on the site, with two PDFs to download: one in the Arkos look, and a plain one for hiring software."],
      ["new", "Projects", "Selected GitHub projects, kept up to date automatically."],
      ["new", "LeetCode", "Solved problems with a difficulty chart, the history of every try, and sorting and filters."],
      ["new", "Privacy", "Visits are counted anonymously, and nothing about your visit is stored on your device."],
    ],
  },
];
