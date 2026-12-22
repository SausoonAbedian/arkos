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
 * site without anyone typing it twice. What a visitor can see or use comes first, in plain words (the homepage shows
 * the first four changes). After that come Admin and the parts nobody sees, because Arkos is a public project.
 */
export const DRAFTED_NOTES: DraftedNote[] = [
  {
    number: "1.1.1",
    date: null,
    summary: "Admin now opens on phones, and keeps your work safer.",
    changes: [
      ["new", "Admin on phones", "Admin used to open on computers only. It now opens on phones too, with the same password and code, and every page fits a small screen."],
      ["fixed", "Admin: Editing", "Text that isn't saved yet stays when another page of Admin is opened, and closing the window asks first. Undo brings back only what was removed, and keeps what was written since."],
      ["fixed", "Admin: Publishing", "Words typed while a page is being published are no longer called published, and coming straight back to a page shows its latest text."],
      ["fixed", "Admin: Projects", "Moving projects quickly always saves the last order."],
      ["fixed", "Admin: Visits", "A period without visits says so, days still to come can't be picked, and a change that rounds to zero has no arrow. The chart no longer stays dimmed after a search for a country."],
      ["fixed", "Admin: Details", "The box beside the pointer in the charts is no longer cut off at the edge of the window, and text no longer shows through the bar with the Publish button."],
    ],
  },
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
      ["new", "Backups", "Everything on the site is now backed up every day, locked so that only its owner can open it. Admin has a tab to make, download and restore backups."],
      ["changed", "Admin", "The menu moved to the left side, in two groups: Site and Running. A new Changelog tab writes and publishes these notes."],
      ["changed", "Admin: Visits", "Visits by the hour in your own time zone, with countries, filters and a file to download."],
      ["new", "Admin: Logs", "A long-term log of events on the site, kept even while the database is away. It holds no visitors' addresses."],
      ["new", "Admin: Performance", "Minute by minute: how many requests came, and how the website, the API and the database coped."],
      ["changed", "Admin sign-in", "The authenticator secret is now stored encrypted."],
    ],
  },
  {
    number: "1.0.0",
    date: "2026-12-19",
    summary: "The first release of arkos.am.",
    changes: [
      ["new", "Homepage", "An opening animation of the Arkos crest, then cards for About, Projects and LeetCode. Works on computers and phones."],
      ["new", "About", "What Arkos is and who is behind it."],
      ["new", "Resume", "Readable on the site, with two PDFs to download: one in the Arkos look, and a plain one for hiring software."],
      ["new", "Projects", "Selected GitHub projects, kept up to date automatically."],
      ["new", "LeetCode", "Solved problems with a difficulty chart, the history of every try, and sorting and filters."],
      ["new", "Privacy", "Visits are counted anonymously, and nothing about your visit is stored on your device."],
      ["new", "Contact", "Email, LinkedIn and GitHub, in the footer of every page."],
      ["new", "Admin", "A private area where the owner edits the homepage, About, the resume, the projects and the contact details. Changes show on the site at once."],
      ["new", "Admin sign-in", "A password and a code from an authenticator app. Admin opens on computers only."],
      ["new", "Admin: Visits", "Anonymous visit counts by page and country."],
      ["new", "Admin: Trackers", "Sets the GitHub and LeetCode names and how often they are refreshed, and shows how the last refresh went."],
    ],
  },
];
