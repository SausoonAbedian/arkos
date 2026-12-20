"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { en } from "@/content/en";

/** The changelog is in the menu only once it has something to show. */
export function SiteHeader({ changelog = false }: { changelog?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { nav } = en;

  const goHome = () => {
    setOpen(false);
    // Already there: the address doesn't change, so nothing else would bring the page back to the top.
    if (pathname === "/") scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };

  return (
    <header
      className="after-impact sticky top-0 z-20 border-b border-gold/15 bg-ink/80 backdrop-blur-md"
      onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Link href="/" aria-label={nav.home} onClick={goHome} className="py-3">
          <Image src="/arkos-wordmark.svg" alt="" width={127} height={22} unoptimized priority />
        </Link>

        <button
          type="button"
          className="-mr-2 p-2 text-sm md:hidden"
          aria-expanded={open}
          aria-controls="main-nav"
          onClick={() => setOpen(!open)}
        >
          <span className="flex items-center gap-2">
            {nav.open}
            <svg viewBox="0 0 16 16" className="size-4 stroke-gold" fill="none" strokeWidth="1.5" aria-hidden>
              <path d={open ? "M3 3 13 13M13 3 3 13" : "M1 4h10l3 3M1 12h14"} />
            </svg>
          </span>
        </button>

        <nav
          id="main-nav"
          aria-label={nav.label}
          className={`${open ? "block" : "hidden"} absolute inset-x-0 top-full border-b border-gold/15 bg-ink px-5 py-3 md:static md:block md:border-0 md:bg-transparent md:p-0`}
        >
          <ul className="md:flex md:gap-8">
            {nav.pages.filter(({ name }) => changelog || name !== "changelog").map(({ href, label }) => {
              const current = pathname === href;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`block py-3 text-base transition-colors hover:text-amber md:py-1 md:text-sm ${current ? "text-amber" : "text-ivory/85"}`}
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </header>
  );
}
