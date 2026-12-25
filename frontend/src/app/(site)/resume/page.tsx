import type { Metadata } from "next";
import { Suspense } from "react";
import { ResumeView } from "@/components/content/resume-view";
import { BeingBuilt } from "@/components/site/being-built";
import type { Resume } from "@/lib/content";
import { getPublic } from "@/lib/published";

export const metadata: Metadata = { title: "Resume" };

/** For a minute or two during a release, the API can still be the one before it, which doesn't know this address. */
async function Written() {
  const resume = await getPublic<Resume>("resume");
  return resume ? <ResumeView resume={resume} /> : <BeingBuilt name="resume" />;
}

export default function ResumePage() {
  return (
    <Suspense fallback={<div className="min-h-svh" aria-busy />}>
      <Written />
    </Suspense>
  );
}
