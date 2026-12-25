import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChangelogView } from "@/components/content/changelog-view";
import { CHANGELOG } from "@/content/changelog";
import { en } from "@/content/en";
import { pageOf } from "@/lib/changelog";

export const metadata: Metadata = { title: en.changelog.title };

async function Published({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const { page } = await searchParams;
  // Only whole numbers are pages. Anything else, and a page past the last one, is an address that leads nowhere.
  const number = page === undefined ? 1 : typeof page === "string" && /^[1-9]\d{0,3}$/.test(page) ? Number(page) : 0;
  const shown = pageOf(CHANGELOG, number);
  if (!shown) notFound();
  return <ChangelogView {...shown} />;
}

export default function ChangelogRoute({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  return (
    <Suspense fallback={<div className="min-h-svh" aria-busy />}>
      <Published searchParams={searchParams} />
    </Suspense>
  );
}
