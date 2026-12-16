import type { Metadata, Viewport } from "next";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { en } from "@/content/en";
import { fontVariables } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: en.site.title, template: `%s · ${en.site.title}` },
  description: en.site.description,
};

export const viewport: Viewport = { colorScheme: "dark", themeColor: "#0b0b0d" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The homepage's opening script marks this element before React starts.
    <html lang="en" className={`${fontVariables} h-full antialiased`} suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-ink focus:px-4 focus:py-2"
        >
          {en.nav.skipToContent}
        </a>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
