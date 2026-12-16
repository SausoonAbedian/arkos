"use client";

import { useState } from "react";
import { useText } from "@/components/language/text-provider";
import { headerOf, tagsIn, textOf, usesTag, type Block, type PhotoSizes, type PublicPage } from "@/lib/content";
import { BlockDetails, BlockLink, ContactLinks, Prose, Tags } from "./parts";
import { Photo } from "./photo";

const FORMATS = ["pdf", "docx", "md"] as const;

export function ResumeView({ page, preview = false }: { page: PublicPage; preview?: boolean }) {
  const [tag, setTag] = useState<string>();
  const { t, language } = useText();
  const header = headerOf(page.body, language);
  // Only tags on dated work are worth filtering by; a plain list of skills is already in view.
  const tags = tagsIn(page.body.blocks.flatMap((section) => section.blocks.filter(isDated)));

  return (
    <main id="content" className="relative flex-1 overflow-x-clip pb-28">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-[36rem] bg-[url(/traces.svg)] bg-[position:78%_30%] bg-no-repeat opacity-35 mask-[radial-gradient(60%_75%_at_80%_25%,black,transparent)]"
      />
      <header className="relative mx-auto grid max-w-6xl gap-x-16 gap-y-10 px-5 pt-20 pb-16 sm:px-8 sm:pt-28 lg:grid-cols-[1fr_15rem] lg:items-end">
        <div>
          <h1 className="text-5xl leading-none font-medium sm:text-7xl">{header.title || t("page.resume")}</h1>
          {header.subtitle && <p className="mt-4 text-xl text-amber sm:text-2xl">{header.subtitle}</p>}
          <Prose text={header.summary} className="mt-7 max-w-2xl text-lg text-ivory/85" />
          <ContactLinks contact={page.contact} className="mt-7" />
        </div>
        {!preview && (
          <div>
            <p className="text-sm text-ash">{t("resume.download")}</p>
            <ul className="mt-3 flex flex-wrap gap-3 lg:flex-col">
              {FORMATS.map((format, i) => (
                <li key={format} className="lg:w-full">
                  <a
                    href={`/api/resume/download/${format}${language === "en" ? "" : `?language=${language}`}`}
                    download
                    className={`cut-corners block px-5 py-2.5 font-medium transition-[filter,background-color] [--cut:9px] ${i === 0 ? "bg-linear-to-b from-hot to-amber text-ink hover:brightness-110" : "bg-gold/15 hover:bg-gold/30"}`}
                  >
                    {t(`resume.${format}`)}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </header>

      {tags.length > 1 && (
        <section aria-label={t("resume.filter")} className="relative mx-auto max-w-6xl px-5 pb-4 sm:px-8">
          <p className="text-sm text-ash">{t("resume.filter")}</p>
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
  const { language } = useText();
  const text = textOf(section, language);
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
  const { plural } = useText();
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
            {plural("resume.work", entry.blocks.length)}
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
  const { language } = useText();
  const text = textOf(block, language);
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
