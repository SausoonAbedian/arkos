import Link from "next/link";
import { en } from "@/content/en";
import { getHomeTexts } from "@/lib/home-texts";
import { CircuitDivider } from "./circuit-divider";

export async function Explore() {
  const texts = await getHomeTexts();
  return (
    <section id="explore" className="relative scroll-mt-16 overflow-clip pb-32 sm:pb-44">
      <CircuitDivider flip />
      <div
        aria-hidden
        className="absolute inset-0 bg-[url(/traces.svg)] bg-[position:50%_60%] bg-no-repeat opacity-35 mask-[radial-gradient(70%_60%_at_80%_70%,black,transparent)]"
      />
      <div className="relative mx-auto mt-10 max-w-6xl px-5 sm:px-8">
        <h2 className="rise-on-scroll text-4xl leading-tight font-medium sm:text-6xl">{texts["explore.title"]}</h2>
        <ul className="mt-14 border-t border-gold/25">
          {en.nav.pages.map(({ name, href, label }) => (
            <li key={href} className="rise-on-scroll border-b border-gold/25">
              <Link
                href={href}
                className="group grid items-center gap-x-8 gap-y-2 py-8 transition-colors hover:bg-gold/5 sm:grid-cols-[16rem_1fr_auto] sm:px-4"
              >
                <h3 className="text-3xl font-medium transition-colors group-hover:text-amber">{label}</h3>
                <p className="text-lg text-ash">{texts[`page.${name}.summary`]}</p>
                <svg
                  aria-hidden
                  viewBox="0 0 64 24"
                  className="hidden h-6 w-16 transition-transform duration-300 group-hover:translate-x-2 sm:block"
                  fill="none"
                  stroke="var(--color-gold)"
                  strokeWidth="1.5"
                >
                  <path d="M0 12H14L20 6H34L40 12H58M50 4 58 12 50 20" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
