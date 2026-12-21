"use client";

import { FileText, Sparkles } from "lucide-react";
import { useState } from "react";
import { en } from "@/content/en";
import { headerOf, tagsIn, textOf, usesTag, type Block, type PhotoSizes, type PublicPage } from "@/lib/content";
import { BlockDetails, BlockLink, Prose, Tags } from "./parts";
import { Photo } from "./photo";

const { resume } = en;

/** The two files: one to look at, one for the software that reads resumes. */
const DOWNLOADS = [
  { format: "designed", Icon: Sparkles, main: true },
  { format: "pdf", Icon: FileText, main: false },
] as const;

export function ResumeView({ page, preview = false }: { page: PublicPage; preview?: boolean }) {
  const [tag, setTag] = useState<string>();
  const header = headerOf(page.body);
  // Only tags on dated work are worth filtering by; a plain list of skills is already in view.
  const tags = tagsIn(page.body.blocks.flatMap((section) => section.blocks.filter(isDated)));

  return (
    // Admin has no footer under its preview, so the golden line doesn't keep room for one there.
    <main id="content" className={`relative flex-1 overflow-x-clip pb-28 ${preview ? "[--footer:0px]" : ""}`}>
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-[36rem] bg-[url(/traces.svg)] bg-[position:78%_30%] bg-no-repeat opacity-35 mask-[radial-gradient(60%_75%_at_80%_25%,black,transparent)]"
      />
      <header className="relative mx-auto max-w-6xl px-5 pt-20 pb-16 sm:px-8 sm:pt-28">
        <h1 className="text-5xl leading-none font-medium sm:text-7xl">{header.title || resume.untitled}</h1>
        {header.subtitle && <p className="mt-4 text-xl text-amber sm:text-2xl">{header.subtitle}</p>}
        {header.details && <p className="mt-3 max-w-3xl text-ash">{header.details}</p>}
        <Prose text={header.summary} className="mt-7 max-w-2xl text-lg text-ivory/85" />
        {!preview && (
          <ul aria-label={resume.download} className="mt-8 flex flex-wrap gap-3">
            {DOWNLOADS.map(({ format, Icon, main }) => (
              <li key={format} className="max-sm:w-full">
                <a
                  href={`/api/resume/download/${format}`}
                  download
                  className={`cut-corners flex min-w-60 items-center gap-3 py-2.5 pr-5 pl-4 transition-[filter,background-color] [--cut:10px] ${main ? "bg-linear-to-b from-hot to-amber text-ink hover:brightness-110" : "bg-gold/15 text-ivory hover:bg-gold/25"}`}
                >
                  <Icon aria-hidden size={22} strokeWidth={1.75} className="shrink-0" />
                  <span>
                    <span className="block leading-tight font-semibold">{resume.files[format].name}</span>
                    <span className="block text-[0.8rem] leading-snug opacity-75">{resume.files[format].note}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </header>

      {tags.length > 1 && (
        <section aria-label={resume.filter} className="relative mx-auto max-w-6xl px-5 pb-4 sm:px-8">
          <p className="text-sm text-ash">{resume.filter}</p>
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

      {page.body.blocks.map((section) => (
        <Section key={section.id} section={section} photos={page.photos} tag={tag} />
      ))}
    </main>
  );
}

const isDated = (block: Block) => Boolean(block.start || block.end || block.ongoing);

function Section({ section, photos, tag }: { section: Block; photos: PhotoSizes; tag?: string }) {
  const text = textOf(section);
  const timeline = section.blocks.some(isDated);
  return (
    <section className="relative mx-auto grid max-w-6xl gap-x-12 gap-y-8 px-5 pt-16 sm:px-8 lg:grid-cols-[14rem_1fr]">
      <div className="lg:sticky lg:top-28 lg:self-start">
        {text.title && <h2 className="text-3xl leading-tight font-medium">{text.title}</h2>}
        {text.subtitle && <p className="mt-2 text-ash">{text.subtitle}</p>}
      </div>
      <div>
        <Photo block={section} photos={photos} sizes="(min-width: 64rem) 40rem, 92vw" className="mb-6 h-auto w-auto max-w-full sm:max-w-md" />
        {(text.body || text.location || isDated(section) || section.link || section.tags.length > 0) && (
          <div className="mb-8 space-y-4">
            <BlockDetails block={section} className="text-sm text-ash" />
            <Prose text={text.body} className="max-w-2xl text-ivory/85" />
            <BlockLink block={section} />
            <Tags tags={section.tags} />
          </div>
        )}
        {timeline ? (
          <ol className="circuit-rail relative">
            {section.blocks.map((entry, i) => (
              <TimelineEntry key={entry.id} entry={entry} photos={photos} tag={tag} startOpen={i === 0} />
            ))}
          </ol>
        ) : (
          section.blocks.length > 0 && (
            <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {section.blocks.map((entry) => (
                <li key={entry.id}>
                  <Entry block={entry} photos={photos} level={3} />
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </section>
  );
}

function TimelineEntry({ entry, photos, tag, startOpen }: { entry: Block; photos: PhotoSizes; tag?: string; startOpen: boolean }) {
  const [opened, setOpened] = useState(startOpen);
  const matches = !tag || usesTag(entry, tag);
  const open = tag ? matches : opened;
  const id = `work-${entry.id}`;
  return (
    <li className={`circuit-stop relative pb-14 pl-10 transition-opacity duration-300 last:pb-0 sm:pl-14 ${matches ? "" : "opacity-30"}`}>
      <Entry block={{ ...entry, blocks: [] }} photos={photos} level={3} />
      {entry.blocks.length > 0 && (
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
            {resume.work(entry.blocks.length)}
          </button>
          <ul id={id} hidden={!open} className="mt-6 space-y-8 border-l border-gold/25 pl-6">
            {entry.blocks.map((child) => (
              <li key={child.id} className={tag && !usesTag(child, tag) && usesAnyTag(entry.blocks, tag) ? "opacity-40" : ""}>
                <Entry block={child} photos={photos} level={4} />
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

const usesAnyTag = (blocks: Block[], tag: string) => blocks.some((block) => usesTag(block, tag));

function Entry({ block, photos, level }: { block: Block; photos: PhotoSizes; level: 3 | 4 | 5 | 6 }) {
  const text = textOf(block);
  const Heading = `h${level}` as const;
  return (
    <div className="space-y-3">
      <div>
        <BlockDetails block={block} className="text-sm text-amber" />
        {text.title && <Heading className={`${level === 3 ? "text-2xl" : "text-lg"} mt-1 leading-snug font-medium`}>{text.title}</Heading>}
        {text.subtitle && <p className="mt-0.5 text-ivory/85">{text.subtitle}</p>}
      </div>
      <Prose text={text.body} className="max-w-2xl text-ivory/80" />
      <Photo block={block} photos={photos} sizes="(min-width: 40rem) 24rem, 80vw" className="h-auto max-h-72 w-auto max-w-full sm:max-w-sm" />
      <BlockLink block={block} />
      <Tags tags={block.tags} />
      {block.blocks.length > 0 && (
        <ul className="space-y-6 border-l border-gold/25 pt-2 pl-6">
          {block.blocks.map((child) => (
            <li key={child.id}>
              <Entry block={child} photos={photos} level={Math.min(level + 1, 6) as 4 | 5 | 6} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
