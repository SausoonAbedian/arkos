import type { Metadata } from "next";
import { Suspense } from "react";
import { AboutView } from "@/components/content/about-view";
import { BeingBuilt } from "@/components/site/being-built";
import type { PublicPage } from "@/lib/content";
import { getText } from "@/content/server-text";
import { getPublic } from "@/lib/published";

export const generateMetadata = async (): Promise<Metadata> => ({ title: (await getText()).t("page.about") });

async function Published() {
  const page = await getPublic<PublicPage>("content/about");
  return page ? <AboutView page={page} /> : <BeingBuilt page="about" />;
}

export default function AboutPage() {
  return (
    <Suspense fallback={<div className="min-h-svh" aria-busy />}>
      <Published />
    </Suspense>
  );
}
