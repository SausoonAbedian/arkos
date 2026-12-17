import { MoreLink } from "@/components/site/more-link";
import { en } from "@/content/en";
import { headerOf, splitText, textOf, type Block, type PhotoSizes, type PublicPage } from "@/lib/content";
import { BlockDetails, BlockLink, ContactLinks, Prose, Tags } from "./parts";
import { Photo } from "./photo";

/** Straight edges on both sides. Only long words break, so narrow columns don't get wide gaps. */
const JUSTIFIED = "text-justify text-pretty hyphens-auto [hyphenate-limit-chars:8_4_4]";

/**
 * About, small enough for one card of the homepage: the top beside the last section, which is the person, and
 * everything between them in one row underneath. The resume is the way to read more.
 */
export function AboutView({ page }: { page: PublicPage }) {
  const header = headerOf(page.body);
  const person = page.body.blocks.at(-1);
  // A section and the blocks inside it stand next to each other.
  const others = page.body.blocks.slice(0, -1).flatMap((section) => [{ ...section, blocks: [] }, ...section.blocks]);
  return (
    <>
      <div className="grid items-center gap-x-12 gap-y-10 lg:grid-cols-[1fr_1.05fr]">
        <header className="rise-on-scroll min-w-0">
          <h2 className="text-4xl leading-[1.1] font-medium sm:text-6xl cards:lg:text-[clamp(2rem,6.2svh,3.75rem)]">{header.title || en.about.title}</h2>
          {header.subtitle && <p className="mt-4 text-xl text-amber cards:text-lg cards:2xl:text-xl low:mt-3">{header.subtitle}</p>}
          <Prose text={header.summary} className={`mt-4 text-lg text-ivory/85 cards:text-base cards:2xl:text-lg low:mt-3 low:space-y-2 low:text-[0.9375rem] low:leading-normal ${JUSTIFIED}`} />
        </header>
        <div data-circuits-start className="rise-on-scroll cut-corners bg-gold/35 p-px [--cut:22px]">
          <div className="cut-corners bg-board p-6 sm:p-7 low:px-6 low:py-5 [--cut:22px]">
            {person && <Person block={person} photos={page.photos} />}
            <ContactLinks contact={page.contact} className="mt-4 low:mt-3" />
            <p className="mt-3 low:mt-2">
              <MoreLink href="/resume">{en.about.more}</MoreLink>
            </p>
          </div>
        </div>
      </div>
      {others.length > 0 && (
        <ul className="mt-12 flex flex-wrap gap-x-10 gap-y-8 cards:mt-[clamp(1rem,3.6svh,3rem)]">
          {others.map((block) => (
            <li
              key={block.id}
              className={`rise-on-scroll ${isOnlyTitle(block) ? "basis-full" : "min-w-60 basis-0 border-t border-gold/30 pt-4 low:pt-3"}`}
              // Several paragraphs take more lines, so they get more of the row.
              style={{ flexGrow: splitText(textOf(block).body).length > 1 ? 1.7 : 1 }}
            >
              <AboutItem block={block} photos={page.photos} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const isOnlyTitle = (block: Block) => block.blocks.length === 0 && !textOf(block).body && !block.photoId;

function Person({ block, photos }: { block: Block; photos: PhotoSizes }) {
  const text = textOf(block);
  return (
    <>
      <div className="flex items-center gap-5">
        <Photo block={block} photos={photos} sizes="8rem" className="size-20 rounded-2xl object-cover low:size-14 low:rounded-xl" />
        <div>
          <BlockDetails block={block} className="text-sm text-amber" />
          {text.title && <h3 className="text-3xl leading-tight font-medium low:text-2xl">{text.title}</h3>}
          {text.subtitle && <p className="mt-1 text-ivory/85">{text.subtitle}</p>}
        </div>
      </div>
      <Prose text={text.body} className={`mt-4 text-ivory/85 low:mt-3 low:text-[0.9375rem] low:leading-normal ${JUSTIFIED}`} />
      <Extras block={block} photos={photos} />
    </>
  );
}

function AboutItem({ block, photos }: { block: Block; photos: PhotoSizes }) {
  const text = textOf(block);
  return (
    <>
      <div className="flex items-center gap-4 cards:gap-3">
        <Photo block={block} photos={photos} sizes="4rem" className="size-12 object-cover cards:size-9" />
        <div>
          <BlockDetails block={block} className="text-sm text-amber" />
          {text.title && <h3 className="text-2xl font-medium low:text-xl">{text.title}</h3>}
          {text.subtitle && <p className="text-ivory/85">{text.subtitle}</p>}
        </div>
      </div>
      <Prose text={text.body} className={`mt-2 text-ash cards:space-y-1.5 cards:text-[0.9375rem] low:mt-1 low:space-y-1 low:text-sm low:leading-normal ${JUSTIFIED}`} />
      <Extras block={block} photos={photos} />
    </>
  );
}

/** What most blocks don't have: a link, skills, and blocks inside them. */
function Extras({ block, photos }: { block: Block; photos: PhotoSizes }) {
  return (
    <div className="mt-3 space-y-3 empty:hidden">
      <BlockLink block={block} />
      <Tags tags={block.tags} />
      {block.blocks.map((child) => (
        <div key={child.id} className="border-l border-gold/25 pl-4">
          <AboutItem block={child} photos={photos} />
        </div>
      ))}
    </div>
  );
}
