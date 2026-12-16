import type { Metadata } from "next";
import { BeingBuilt } from "@/components/site/being-built";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  return <BeingBuilt href="/projects" />;
}
