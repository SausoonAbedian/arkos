import { en } from "@/content/en";
import { headerOf, textOf, type Block, type PhotoSizes, type PublicPage } from "@/lib/content";
import { BlockDetails, BlockLink, ContactLinks, Prose, Tags } from "./parts";
import { Photo } from "./photo";

/** Straight edges on both sides. Only long words break, so narrow columns don't get wide gaps. */
const JUSTIFIED = "text-justify text-pretty hyphens-auto [hyphenate-limit-chars:8_4_4]";

/** How wide each block under a section starts out. They grow from there, so a row never has an empty end. */
function widthFor(count: number): string {
  if (count === 1) return "max-w-3xl";
  const half = "sm:basis-[calc(50%-1.5rem)]";
  return count % 3 !== 0 && count % 2 === 0 ? half : `${half} lg:basis-[calc(100%/3-2rem)]`;
}

export function AboutView({ page }: { page: PublicPage }) {
  const header = headerOf(page.body);
  const { email, linkedIn, gitHub } = page.contact;
  return (
    <main id="content" className="relative flex-1 overflow-x-clip pb-28">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-[40rem] bg-[url(/traces.svg)] bg-[position:80%_32%] bg-no-repeat opacity-40 mask-[radial-gradient(60%_75%_at_78%_35%,black,transparent)]"
      />
      <header className="relative mx-auto max-w-6xl px-5 pt-20 pb-20 sm:px-8 sm:pt-32">
        <h1 className="max-w-4xl text-5xl leading-[1.05] font-medium sm:text-7xl">{header.title || en.nav.pages[0].label}</h1>
        {header.subtitle && <p className="mt-6 max-w-2xl text-xl text-amber sm:text-2xl">{header.subtitle}</p>}
        <Prose text={header.summary} className={`mt-7 max-w-2xl text-lg text-ivory/85 ${JUSTIFIED}`} />
      </header>
      <div className="relative space-y-24 sm:space-y-36">
        {page.body.blocks.map((block, i) => (
          <AboutSection key={block.id} block={block} photos={page.photos} photoFirst={i % 2 === 1} />
        ))}
        {(email || linkedIn || gitHub) && (
          <section className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="text-4xl font-medium sm:text-5xl">{en.about.contact}</h2>
            <ContactLinks contact={page.contact} className="mt-7 text-xl" />
          </section>
        )}
      </div>
    </main>
  );
}

function AboutSection({ block, photos, photoFirst }: { block: Block; photos: PhotoSizes; photoFirst: boolean }) {
  const text = textOf(block);
  const hasPhoto = !!block.photoId && !!photos[block.photoId];
  return (
    <section className="mx-auto max-w-6xl px-5 sm:px-8">
      <div className={hasPhoto ? "grid items-center gap-x-16 gap-y-10 lg:grid-cols-2" : ""}>
        <div className="rise-on-scroll">
          <BlockDetails block={block} className="mb-2 text-sm text-amber" />
          {text.title && <h2 className="max-w-3xl text-4xl leading-tight font-medium sm:text-5xl">{text.title}</h2>}
          {text.subtitle && <p className="mt-3 text-xl text-ivory/85">{text.subtitle}</p>}
          <Prose text={text.body} className={`mt-6 max-w-2xl text-lg text-ivory/85 ${JUSTIFIED}`} />
          <div className="mt-5 space-y-4 empty:hidden">
            <BlockLink block={block} />
            <Tags tags={block.tags} />
          </div>
        </div>
        {hasPhoto && (
          <div className={`rise-on-scroll ${photoFirst ? "lg:-order-1" : ""}`}>
            <Photo block={block} photos={photos} sizes="(min-width: 64rem) 32rem, 92vw" className="cut-corners h-auto max-h-[34rem] w-auto max-w-full [--cut:28px]" />
          </div>
        )}
      </div>
      {block.blocks.length > 0 && (
        <ul className="mt-14 flex flex-wrap justify-center gap-12">
          {block.blocks.map((child) => (
            <li key={child.id} className={`rise-on-scroll min-w-0 grow basis-full border-t border-gold/30 pt-6 ${widthFor(block.blocks.length)}`}>
              <AboutItem block={child} photos={photos} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AboutItem({ block, photos }: { block: Block; photos: PhotoSizes }) {
  const text = textOf(block);
  return (
    <div className="space-y-3">
      <Photo block={block} photos={photos} sizes="(min-width: 40rem) 22rem, 92vw" className="h-auto max-h-64 w-auto max-w-full" />
      <div>
        <BlockDetails block={block} className="mb-1 text-sm text-amber" />
        {text.title && <h3 className="text-2xl font-medium">{text.title}</h3>}
        {text.subtitle && <p className="text-ivory/85">{text.subtitle}</p>}
      </div>
      <Prose text={text.body} className={`text-ash ${JUSTIFIED}`} />
      <BlockLink block={block} />
      <Tags tags={block.tags} />
      {block.blocks.map((child) => (
        <div key={child.id} className="border-l border-gold/25 pl-5">
          <AboutItem block={child} photos={photos} />
        </div>
      ))}
    </div>
  );
}
