import Link from "next/link";
import type { ReactNode } from "react";

/** The way from a short version to the page that has all of it. */
export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="group/more inline-flex items-center gap-4 py-1 text-lg text-amber transition-colors hover:text-hot">
      {children}
      <svg
        aria-hidden
        viewBox="0 0 64 24"
        className="h-5 w-13 transition-transform duration-300 group-hover/more:translate-x-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d="M0 12H14L20 6H34L40 12H58M50 4 58 12 50 20" />
      </svg>
    </Link>
  );
}
