import type { Metadata } from "next";
import { PrivacyView } from "@/components/content/privacy-view";
import { en } from "@/content/en";

export const metadata: Metadata = { title: en.privacy.title };

export default function PrivacyRoute() {
  return <PrivacyView />;
}
