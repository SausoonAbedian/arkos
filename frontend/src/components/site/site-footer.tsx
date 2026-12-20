import { Mail } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { en } from "@/content/en";
import type { Contact } from "@/lib/content";
import { getRemembered } from "@/lib/remembered";

const { footer } = en;

/** LinkedIn's and GitHub's own marks, on a 24 by 24 grid. Lucide has no company logos. */
const MARKS = {
  linkedIn:
    "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z",
  gitHub:
    "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
};

function Mark({ path }: { path: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="currentColor">
      <path d={path} />
    </svg>
  );
}

/**
 * The ways to get in touch that are filled in under Admin's Contact, each as an icon. Email opens the visitor's mail
 * program, and the other two open in a new tab. One that is empty has no icon, and with none there is nothing here.
 */
async function ContactIcons() {
  const contact = await getRemembered<Contact>("contact", {});
  const links = [
    contact.email && { name: footer.email, href: `mailto:${contact.email}`, icon: <Mail aria-hidden size={21} strokeWidth={1.75} />, newTab: false },
    contact.linkedIn && { name: footer.linkedIn, href: contact.linkedIn, icon: <Mark path={MARKS.linkedIn} />, newTab: true },
    contact.gitHub && { name: footer.gitHub, href: contact.gitHub, icon: <Mark path={MARKS.gitHub} />, newTab: true },
  ].filter((link) => !!link);
  if (links.length === 0) return null;
  return (
    <ul aria-label={footer.contact} className="flex shrink-0 items-center max-sm:col-start-3 max-sm:row-start-1 sm:ml-2 sm:gap-1 sm:border-l sm:border-gold/15 sm:pl-5">
      {links.map(({ name, href, icon, newTab }) => (
        <li key={name}>
          <a
            href={href}
            aria-label={name}
            title={name}
            {...(newTab ? { target: "_blank", rel: "me noopener noreferrer" } : { rel: "me" })}
            className="grid size-8 place-items-center text-ash transition-colors hover:text-amber sm:size-9"
          >
            {icon}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * Stays at the bottom of the window, like the header at the top. Slimmer on low windows, and only a phone on its side
 * has no room for it. On phones the icons share the first line with the copyright, and the notice about MaxMind has the
 * whole width under them, which keeps the footer low.
 */
export function SiteFooter() {
  return (
    <footer className="after-impact mt-auto border-t border-gold/15 bottom-0 z-10 bg-ink/80 backdrop-blur-md [@media(min-height:40rem)]:sticky md:[@media(min-height:34rem)]:sticky">
      <div className="mx-auto max-w-6xl items-center justify-center gap-x-4 gap-y-1 px-5 py-3 text-sm text-ash max-sm:grid max-sm:grid-cols-[auto_1fr_auto] sm:flex sm:px-8 md:h-[calc(var(--footer)-1px)] md:py-0">
        <Image src="/arkos-mark.svg" alt="" width={28} height={28} unoptimized />
        <div className="max-sm:contents sm:space-y-1">
          <p>
            {footer.copyright}{" "}
            <span className="whitespace-nowrap">
              <span aria-hidden className="opacity-50">
                ·
              </span>{" "}
              {/* Larger to press than it looks, without making the footer taller. */}
              <Link href="/privacy" className="relative underline underline-offset-2 after:absolute after:-inset-x-1.5 after:-inset-y-3 hover:text-amber">
                {footer.privacy}
              </Link>
            </span>
          </p>
          <p className="text-xs max-sm:col-span-3 max-sm:row-start-2">
            {footer.maxMind}{" "}
            <a href="https://www.maxmind.com" rel="noopener" className="underline underline-offset-2 hover:text-amber">
              https://www.maxmind.com
            </a>
            .
          </p>
        </div>
        <ContactIcons />
      </div>
    </footer>
  );
}
