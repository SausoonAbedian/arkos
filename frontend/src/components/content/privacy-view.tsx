import { PageTraces } from "@/components/tracked/page-traces";
import { en } from "@/content/en";

const { privacy } = en;

// The pad sits at the middle of the heading's line.
const stop = "circuit-stop relative pb-12 pl-10 [--pad:7px] last:pb-0 sm:pl-14";
const heading = "font-display text-2xl leading-tight font-medium";
const words = "mt-2 max-w-2xl text-ivory/85";

/**
 * What the site counts about a visit and what it never saves, on the resume's circuit line. The last part gives the
 * address from Admin's Contact. Without an address there is nobody to write to, so that part isn't there.
 */
export function PrivacyView({ email }: { email?: string | null }) {
  return (
    // The golden line ends the page, so it needs this much room under it: see .circuit-rail in globals.css.
    <main id="content" className="relative flex-1 overflow-x-clip pb-28">
      <PageTraces />
      <header className="relative mx-auto max-w-6xl px-5 pt-20 pb-4 sm:px-8 sm:pt-28">
        <h1 className="text-5xl leading-none font-medium sm:text-7xl">{privacy.title}</h1>
        <p className="mt-4 text-xl text-amber sm:text-2xl">{privacy.intro}</p>
      </header>
      <div className="relative mx-auto max-w-6xl px-5 pt-14 sm:px-8">
        <div className="circuit-rail relative">
          {privacy.parts.map(({ title, text }) => (
            <section key={title} className={stop}>
              <h2 className={heading}>{title}</h2>
              <p className={words}>{text}</p>
            </section>
          ))}
          {email && (
            <section className={stop}>
              <h2 className={heading}>{privacy.questions.title}</h2>
              <p className={words}>
                {privacy.questions.writeTo}{" "}
                {/* Larger to press than it looks. A long address breaks where it has to, and keeps its full stop. */}
                <a href={`mailto:${email}`} className="py-3 wrap-anywhere text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
                  {email}
                </a>
                .
              </p>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
