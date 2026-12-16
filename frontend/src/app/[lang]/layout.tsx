import type { Metadata, Viewport } from "next";
import { LanguageOffer } from "@/components/language/language-offer";
import { TextProvider } from "@/components/language/text-provider";
import { VisitorProvider } from "@/components/language/visitor";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { LANGUAGES, LANGUAGES_ON } from "@/content/languages";
import { getText } from "@/content/server-text";
import { fontVariables } from "../fonts";
import "../globals.css";

/** Every language is prepared in advance. Visitors never see it in the address: see proxy.ts. */
export const generateStaticParams = () => LANGUAGES.map((lang) => ({ lang }));

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getText();
  return { title: { default: t("site.title"), template: `%s · ${t("site.title")}` }, description: t("site.description") };
}

export const viewport: Viewport = { colorScheme: "dark", themeColor: "#0b0b0d" };

export default async function SiteLayout({ children }: LayoutProps<"/[lang]">) {
  const { t, language, changed } = await getText();
  return (
    // The homepage's opening script marks this element before React starts.
    <html lang={language} className={`${fontVariables} h-full antialiased`} suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-ink focus:px-4 focus:py-2"
        >
          {t("nav.skip")}
        </a>
        <TextProvider language={language} changed={changed}>
          <VisitorProvider>
            <SiteHeader />
            {children}
            {LANGUAGES_ON && <LanguageOffer />}
          </VisitorProvider>
        </TextProvider>
        <SiteFooter />
      </body>
    </html>
  );
}
