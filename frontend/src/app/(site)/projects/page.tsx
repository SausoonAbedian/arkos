import type { Metadata } from "next";
import { Suspense } from "react";
import { BeingBuilt } from "@/components/site/being-built";
import { ProjectsView } from "@/components/tracked/projects-view";
import { getPublic } from "@/lib/published";
import type { ProjectsPage } from "@/lib/tracked";

export const metadata: Metadata = { title: "Projects" };

async function Latest() {
  const page = await getPublic<ProjectsPage>("projects");
  return page ? <ProjectsView page={page} /> : <BeingBuilt href="/projects" />;
}

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-svh" aria-busy />}>
      <Latest />
    </Suspense>
  );
}
