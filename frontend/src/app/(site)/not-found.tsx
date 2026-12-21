import type { Metadata } from "next";
import Link from "next/link";
import { en } from "@/content/en";

export const metadata: Metadata = { title: en.missing.title };

/** For a page of the site that has nothing to show, such as the changelog before its first version. The header and the footer are already around it. */
export default function NothingHere() {
  return (
    <main id="content" className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-5 py-32 sm:px-8">
      <h1 className="text-5xl font-medium sm:text-6xl">{en.missing.title}</h1>
      <p className="mt-6 max-w-md text-lg text-ivory/85">{en.missing.text}</p>
      <p className="mt-6">
        <Link href="/" className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
          {en.missing.home}
        </Link>
      </p>
    </main>
  );
}
