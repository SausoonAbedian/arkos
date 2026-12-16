import { en } from "@/content/en";
import { getHomeTexts } from "@/lib/home-texts";

/** Stands in for a page until its build step. */
export async function BeingBuilt({ href }: { href: (typeof en.nav.pages)[number]["href"] }) {
  const page = en.nav.pages.find((candidate) => candidate.href === href)!;
  return (
    <main id="content" className="relative flex flex-1 flex-col justify-center overflow-clip">
      <div
        aria-hidden
        className="absolute inset-0 bg-[url(/traces.svg)] bg-[position:70%_38%] bg-no-repeat opacity-40 mask-[radial-gradient(60%_80%_at_75%_50%,black,transparent)]"
      />
      <div className="relative mx-auto w-full max-w-6xl px-5 py-32 sm:px-8">
        <h1 className="text-5xl font-medium sm:text-6xl">{page.label}</h1>
        <p className="mt-6 max-w-md text-lg text-ivory/85">{(await getHomeTexts())[`page.${page.name}.summary`]}</p>
        <p className="mt-2 text-ash">{en.soon}</p>
      </div>
    </main>
  );
}
