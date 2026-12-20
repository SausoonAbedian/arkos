import type { Metadata } from "next";
import { PrivacyView } from "@/components/content/privacy-view";
import { en } from "@/content/en";
import type { Contact } from "@/lib/content";
import { getRemembered } from "@/lib/remembered";

export const metadata: Metadata = { title: en.privacy.title };

export default async function PrivacyRoute() {
  const { email } = await getRemembered<Contact>("contact", {});
  return <PrivacyView email={email} />;
}
