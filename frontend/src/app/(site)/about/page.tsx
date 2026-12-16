import type { Metadata } from "next";
import { BeingBuilt } from "@/components/site/being-built";

export const metadata: Metadata = { title: "About" };

export default function AboutPage() {
  return <BeingBuilt href="/about" />;
}
