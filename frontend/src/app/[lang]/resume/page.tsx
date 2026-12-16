import type { Metadata } from "next";
import { Suspense } from "react";
import { ResumeView } from "@/components/content/resume-view";
import { BeingBuilt } from "@/components/site/being-built";
import type { PublicPage } from "@/lib/content";
import { getText } from "@/content/server-text";
import { getPublic } from "@/lib/published";

export const generateMetadata = async (): Promise<Metadata> => ({ title: (await getText()).t("page.resume") });

async function Published() {
  const page = await getPublic<PublicPage>("content/resume");
  return page ? <ResumeView page={page} /> : <BeingBuilt page="resume" />;
}

export default function ResumePage() {
  return (
    <Suspense fallback={<div className="min-h-svh" aria-busy />}>
      <Published />
    </Suspense>
  );
}
