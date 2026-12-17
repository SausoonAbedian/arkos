import Image from "next/image";
import { en } from "@/content/en";

/** Stays at the bottom of the window, like the header at the top. Slimmer on low windows, and only a phone on its side has no room for it. */
export function SiteFooter() {
  return (
    <footer className="after-impact mt-auto border-t border-gold/15 bottom-0 z-10 bg-ink/80 backdrop-blur-md [@media(min-height:40rem)]:sticky md:[@media(min-height:34rem)]:sticky">
      <div className="mx-auto flex max-w-6xl items-center justify-center gap-4 px-5 py-3 text-sm text-ash sm:px-8 md:h-[calc(var(--footer)-1px)] md:py-0">
        <Image src="/arkos-mark.svg" alt="" width={28} height={28} unoptimized />
        <div className="space-y-1">
          <p>{en.footer.copyright}</p>
          <p className="text-xs">
            {en.footer.maxMind}{" "}
            <a href="https://www.maxmind.com" rel="noopener" className="underline underline-offset-2 hover:text-amber">
              https://www.maxmind.com
            </a>
            .
          </p>
        </div>
      </div>
    </footer>
  );
}
