import type { Metadata } from "next";
import { Suspense } from "react";
import { BeingBuilt } from "@/components/site/being-built";
import { LeetCodeView } from "@/components/tracked/leetcode-view";
import { getText } from "@/content/server-text";
import { getPublic } from "@/lib/published";
import type { LeetCodePage } from "@/lib/tracked";

export const generateMetadata = async (): Promise<Metadata> => ({ title: (await getText()).t("page.leetcode") });

async function Latest() {
  const page = await getPublic<LeetCodePage>("leetcode");
  return page ? <LeetCodeView page={page} /> : <BeingBuilt page="leetcode" />;
}

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-svh" aria-busy />}>
      <Latest />
    </Suspense>
  );
}
