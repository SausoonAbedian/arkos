import type { Metadata } from "next";
import { BeingBuilt } from "@/components/site/being-built";

export const metadata: Metadata = { title: "LeetCode" };

export default function LeetCodePage() {
  return <BeingBuilt href="/leetcode" />;
}
