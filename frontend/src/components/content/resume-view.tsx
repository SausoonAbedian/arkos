"use client";

import { FileText, Sparkles } from "lucide-react";
import { useState } from "react";
import { en } from "@/content/en";
import { tagsIn, usesTag, type Resume, type ResumeEntry } from "@/lib/content";
import { EntryDetails, EntryLink, Prose, Tags } from "./parts";

const words = en.resume;

/** The two files: one to look at, one for the software that reads resumes. */
const DOWNLOADS = [
  { format: "designed", Icon: Sparkles, main: true },
  { format: "pdf", Icon: FileText, main: false },
] as const;

export function ResumeView({ resume }: { resume: Resume }) {
  const [tag, setTag] = useState<string>();
  // Only tags on dated work are worth filtering by; a plain list of skills is already in view.
  const tags = tagsIn(resume.sections.flatMap((section) => section.entries.filter(isDated)));

  return (
    <main id="content" className="relative flex-1 overflow-x-clip pb-28">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-[36rem] bg-[url(/traces.svg)] bg-[position:78%_30%] bg-no-repeat opacity-35 mask-[radial-gradient(60%_75%_at_80%_25%,black,transparent)]"
      />
      <header className="relative mx-auto max-w-6xl px-5 pt-20 pb-16 sm:px-8 sm:pt-28">
        <h1 className="text-5xl leading-none font-medium sm:text-7xl">{resume.name}</h1>
        {resume.headline && <p className="mt-4 text-xl text-amber sm:text-2xl">{resume.headline}</p>}
        {resume.details && <p className="mt-3 max-w-3xl text-ash">{resume.details}</p>}
        <Prose text={resume.summary} className="mt-7 max-w-2xl text-lg text-ivory/85" />
        <ul aria-label={words.download} className="mt-8 flex flex-wrap gap-3">
          {DOWNLOADS.map(({ format, Icon, main }) => (
            <li key={format} className="max-sm:w-full">
              <a
                href={`/api/resume/download/${format}`}
                download
                className={`cut-corners flex min-w-60 items-center gap-3 py-2.5 pr-5 pl-4 transition-[filter,background-color] [--cut:10px] ${main ? "bg-linear-to-b from-hot to-amber text-ink hover:brightness-110" : "bg-gold/15 text-ivory hover:bg-gold/25"}`}
              >
                <Icon aria-hidden size={22} strokeWidth={1.75} className="shrink-0" />
                <span>
                  <span className="block leading-tight font-semibold">{words.files[format].name}</span>
                  <span className="block text-[0.8rem] leading-snug opacity-75">{words.files[format].note}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </header>

      {tags.length > 1 && (
        <section aria-label={words.filter} className="relative mx-auto max-w-6xl px-5 pb-4 sm:px-8">
          <p className="text-sm text-ash">{words.filter}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {tags.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={tag === name}
                onClick={() => setTag(tag === name ? undefined : name)}
                className="border border-gold/30 px-3 py-1.5 text-sm transition-colors hover:border-gold aria-pressed:border-amber aria-pressed:bg-amber aria-pressed:text-ink"
              >
                {name}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* The resume never changes while it is read, so an entry's place in it is as good as a name. */}
      {resume.sections.map((section, i) => (
        <Section key={i} section={section} id={`${i}`} tag={tag} />
      ))}
    </main>
  );
}

const isDated = (entry: ResumeEntry) => Boolean(entry.start || entry.end || entry.ongoing);

function Section({ section, id, tag }: { section: ResumeEntry; id: string; tag?: string }) {
  const timeline = section.entries.some(isDated);
  return (
    <section className="relative mx-auto grid max-w-6xl gap-x-12 gap-y-8 px-5 pt-16 sm:px-8 lg:grid-cols-[14rem_1fr]">
      <div className="lg:sticky lg:top-28 lg:self-start">
        {section.title && <h2 className="text-3xl leading-tight font-medium">{section.title}</h2>}
        {section.subtitle && <p className="mt-2 text-ash">{section.subtitle}</p>}
      </div>
      <div>
        {(section.text.length > 0 || section.place || isDated(section) || section.link || section.tags.length > 0) && (
          <div className="mb-8 space-y-4">
            <EntryDetails entry={section} className="text-sm text-ash" />
            <Prose text={section.text} className="max-w-2xl text-ivory/85" />
            <EntryLink entry={section} />
            <Tags tags={section.tags} />
          </div>
        )}
        {timeline ? (
          <ol className="circuit-rail relative">
            {section.entries.map((entry, i) => (
              <TimelineEntry key={i} entry={entry} id={`work-${id}-${i}`} tag={tag} startOpen={i === 0} />
            ))}
          </ol>
        ) : (
          section.entries.length > 0 && (
            <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {section.entries.map((entry, i) => (
                <li key={i}>
                  <Entry entry={entry} level={3} />
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </section>
  );
}

function TimelineEntry({ entry, id, tag, startOpen }: { entry: ResumeEntry; id: string; tag?: string; startOpen: boolean }) {
  const [opened, setOpened] = useState(startOpen);
  const matches = !tag || usesTag(entry, tag);
  const open = tag ? matches : opened;
  return (
    <li className={`circuit-stop relative pb-14 pl-10 transition-opacity duration-300 last:pb-0 sm:pl-14 ${matches ? "" : "opacity-30"}`}>
      <Entry entry={{ ...entry, entries: [] }} level={3} />
      {entry.entries.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            disabled={!!tag}
            onClick={() => setOpened(!opened)}
            className="mt-5 flex items-center gap-2 text-amber enabled:hover:text-hot disabled:text-ash"
          >
            <svg aria-hidden viewBox="0 0 16 16" className={`size-4 transition-transform ${open ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M5 3l6 5-6 5" />
            </svg>
            {words.work(entry.entries.length)}
          </button>
          <ul id={id} hidden={!open} className="mt-6 space-y-8 border-l border-gold/25 pl-6">
            {entry.entries.map((child, i) => (
              <li key={i} className={tag && !usesTag(child, tag) && usesAnyTag(entry.entries, tag) ? "opacity-40" : ""}>
                <Entry entry={child} level={4} />
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

const usesAnyTag = (entries: ResumeEntry[], tag: string) => entries.some((entry) => usesTag(entry, tag));

function Entry({ entry, level }: { entry: ResumeEntry; level: 3 | 4 | 5 | 6 }) {
  const Heading = `h${level}` as const;
  return (
    <div className="space-y-3">
      <div>
        <EntryDetails entry={entry} className="text-sm text-amber" />
        {entry.title && <Heading className={`${level === 3 ? "text-2xl" : "text-lg"} mt-1 leading-snug font-medium`}>{entry.title}</Heading>}
        {entry.subtitle && <p className="mt-0.5 text-ivory/85">{entry.subtitle}</p>}
      </div>
      <Prose text={entry.text} className="max-w-2xl text-ivory/80" />
      <EntryLink entry={entry} />
      <Tags tags={entry.tags} />
      {entry.entries.length > 0 && (
        <ul className="space-y-6 border-l border-gold/25 pt-2 pl-6">
          {entry.entries.map((child, i) => (
            <li key={i}>
              <Entry entry={child} level={Math.min(level + 1, 6) as 4 | 5 | 6} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
