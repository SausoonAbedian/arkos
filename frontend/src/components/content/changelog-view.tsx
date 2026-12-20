"use client";

import { RefreshCw, Sparkles, Wrench, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { en } from "@/content/en";
import { byYear, formatDay, pagesAround, type Change, type ChangeKind, type ChangelogPage, type Version } from "@/lib/changelog";
import { Prose } from "./parts";

const { changelog } = en;

export const KIND_ICONS: Record<ChangeKind, LucideIcon> = { new: Sparkles, fixed: Wrench, changed: RefreshCw };

/** Every version on the resume's circuit line: the newest one open, the older ones closed. */
export function ChangelogView({ log, preview = false }: { log: ChangelogPage; preview?: boolean }) {
  const newest = log.page === 1 ? log.versions[0]?.id : undefined;
  return (
    // The golden line ends the page, so it needs this much room under it: see .circuit-rail in globals.css.
    // Admin has no footer under its preview, so the line doesn't keep room for one there.
    <main id="content" className={`relative flex-1 overflow-x-clip pb-28 ${preview ? "[--footer:0px]" : ""}`}>
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-[36rem] bg-[url(/traces.svg)] bg-[position:78%_30%] bg-no-repeat opacity-35 mask-[radial-gradient(60%_75%_at_80%_25%,black,transparent)]"
      />
      <header className="relative mx-auto max-w-6xl px-5 pt-20 pb-4 sm:px-8 sm:pt-28">
        <h1 className="text-5xl leading-none font-medium sm:text-7xl">{changelog.title}</h1>
        <p className="mt-4 text-xl text-amber sm:text-2xl">{changelog.intro}</p>
      </header>

      {byYear(log.versions).map(({ year, versions }) => (
        <section key={year} className="relative mx-auto grid max-w-6xl gap-x-12 gap-y-8 px-5 pt-16 sm:px-8 lg:grid-cols-[14rem_1fr]">
          <h2 className="text-3xl leading-tight font-medium lg:sticky lg:top-28 lg:self-start">{year || changelog.notReleased}</h2>
          <ol className="circuit-rail relative">
            {versions.map((version) => (
              <VersionEntry key={version.id} version={version} newest={version.id === newest} />
            ))}
          </ol>
        </section>
      ))}

      {log.pages > 1 && <Pages page={log.page} pages={log.pages} />}
    </main>
  );
}

/** The date, the number and the sentence about it, as the page and the homepage's card both show them. */
export function VersionTop({ version, level, card = false }: { version: Version; level: 3 | 4; card?: boolean }) {
  const Heading = `h${level}` as const;
  return (
    <>
      <p className="text-sm text-amber">{version.date ? <time dateTime={version.date}>{formatDay(version.date)}</time> : changelog.noDate}</p>
      {/* The homepage's card has to fit a laptop's low window. */}
      <Heading className={`metal-text mt-1 w-fit font-display text-5xl leading-none font-semibold sm:text-6xl ${card ? "low:text-5xl" : ""}`}>{version.number || "?"}</Heading>
      {version.summary && <p className={`mt-3 text-lg text-ivory/85 ${card ? "cards:lg:line-clamp-2 low:mt-2 low:line-clamp-1" : ""}`}>{version.summary}</p>}
    </>
  );
}

/** One change: its kind, what it is about, and a sentence or two. */
export function ChangeEntry({ change, level, short = false }: { change: Change; level: 4 | 5; short?: boolean }) {
  const Icon = KIND_ICONS[change.kind];
  const Heading = `h${level}` as const;
  return (
    <>
      <p className="flex items-center gap-2 text-sm text-amber">
        <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
        {changelog.kinds[change.kind]}
      </p>
      {change.title && (
        <Heading title={short ? change.title : undefined} className={`mt-1.5 font-display text-lg leading-snug font-medium ${short ? "cards:lg:truncate low:mt-1" : ""}`}>
          {change.title}
        </Heading>
      )}
      {short ? (
        change.text && <p className="mt-1 text-ivory/80 cards:lg:line-clamp-2 low:mt-0.5">{change.text.replace(/\s*\n\s*(- )?/g, " ")}</p>
      ) : (
        <Prose text={change.text} className="mt-1.5 max-w-2xl text-ivory/80" />
      )}
    </>
  );
}

function VersionEntry({ version, newest }: { version: Version; newest: boolean }) {
  const [open, setOpen] = useState(newest);
  const id = `changes-${version.id}`;
  const count = version.changes.length;
  return (
    <li data-newest={newest || undefined} className="circuit-stop relative pb-14 pl-10 last:pb-0 sm:pl-14">
      <VersionTop version={version} level={3} />
      {count > 0 && (
        <>
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="mt-2 flex min-h-10 items-center gap-2 text-amber hover:text-hot">
            <svg aria-hidden viewBox="0 0 16 16" className={`size-4 transition-transform ${open ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M5 3l6 5-6 5" />
            </svg>
            {open ? changelog.hide(count) : changelog.show(count)}
          </button>
          <ul id={id} hidden={!open} className="mt-4 space-y-7 border-l border-gold/25 pl-6">
            {version.changes.map((change) => (
              <li key={change.id}>
                <ChangeEntry change={change} level={4} />
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

const addressOf = (page: number) => (page === 1 ? "/changelog" : `/changelog?page=${page}`);
const box = "grid h-10 min-w-10 place-items-center border px-3 font-display transition-colors";

/** Ten versions a page: Newer and Older, and the numbers between them. */
function Pages({ page, pages }: { page: number; pages: number }) {
  const step = (to: number, label: string) =>
    to >= 1 && to <= pages ? (
      <Link href={addressOf(to)} className={`${box} border-gold/35 hover:border-gold hover:text-amber`}>
        {label}
      </Link>
    ) : (
      <span aria-disabled className={`${box} border-ivory/10 text-ivory/35`}>
        {label}
      </span>
    );
  return (
    <nav aria-label={changelog.pages} className="relative mx-auto max-w-6xl px-5 pt-14 sm:px-8 lg:grid lg:grid-cols-[14rem_1fr] lg:gap-x-12">
      <ul className="flex flex-wrap gap-2.5 lg:col-start-2">
        <li>{step(page - 1, changelog.newer)}</li>
        {pagesAround(page, pages).map((number, i) => (
          <li key={number ?? `gap-${i}`}>
            {number === null ? (
              <span aria-hidden className="grid h-10 w-6 place-items-center text-ash">
                …
              </span>
            ) : (
              <Link
                href={addressOf(number)}
                aria-label={changelog.page(number)}
                aria-current={number === page ? "page" : undefined}
                className={`${box} border-gold/35 hover:border-gold hover:text-amber aria-[current=page]:border-amber aria-[current=page]:bg-amber aria-[current=page]:text-ink`}
              >
                {number}
              </Link>
            )}
          </li>
        ))}
        <li>{step(page + 1, changelog.older)}</li>
      </ul>
    </nav>
  );
}
