"use client";

import { en } from "@/content/en";

export default function SiteError({ reset }: { reset: () => void }) {
  return (
    <main id="content" className="flex flex-1 flex-col items-center justify-center gap-6 px-5 py-32 text-center">
      <h1 className="text-4xl font-medium">{en.error.title}</h1>
      <button type="button" onClick={reset} className="border border-gold/40 px-5 py-2.5 hover:border-gold hover:text-amber">
        {en.error.retry}
      </button>
    </main>
  );
}
