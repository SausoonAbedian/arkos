import type { Metadata } from "next";
import { Suspense } from "react";
import { AboutView } from "@/components/content/about-view";
import { BeingBuilt } from "@/components/site/being-built";
import { getPublished } from "@/lib/published";

export const metadata: Metadata = { title: "About" };

async function Published() {
  const page = await getPublished("about");
  return page ? <AboutView page={page} /> : <BeingBuilt href="/about" />;
}

export default function AboutPage() {
  return (
    <Suspense fallback={<div className="min-h-svh" aria-busy />}>
      <Published />
    </Suspense>
  );
}
