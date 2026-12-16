import type { Metadata } from "next";
import { BeingBuilt } from "@/components/site/being-built";

export const metadata: Metadata = { title: "Resume" };

export default function ResumePage() {
  return <BeingBuilt href="/resume" />;
}
