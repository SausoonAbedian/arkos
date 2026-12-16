import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getText } from "@/content/server-text";

export const generateMetadata = async (): Promise<Metadata> => ({ title: (await getText()).t("missing.title") });

/** Where proxy.ts sends every address that isn't a page, for an honest "not found" in the visitor's language. */
export default function Missing() {
  notFound();
}
