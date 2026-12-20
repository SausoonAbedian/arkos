import type { ReactNode } from "react";
import { PrivacyNotice } from "@/components/site/privacy-notice";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { VisitCounter } from "@/components/site/visit-counter";
import { en } from "@/content/en";
import type { ChangelogPage } from "@/lib/changelog";
import { getRemembered } from "@/lib/remembered";

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const changelog = await getRemembered<ChangelogPage | null>("changelog", null);
  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-ink focus:px-4 focus:py-2"
      >
        {en.nav.skipToContent}
      </a>
      <SiteHeader changelog={changelog !== null} />
      {children}
      <SiteFooter />
      <PrivacyNotice />
      <VisitCounter />
    </>
  );
}
