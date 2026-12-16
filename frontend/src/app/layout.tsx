import type { Metadata, Viewport } from "next";
import { en } from "@/content/en";
import { getHomeTexts } from "@/lib/home-texts";
import { fontVariables } from "./fonts";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: { default: en.site.title, template: `%s · ${en.site.title}` }, description: (await getHomeTexts())["site.description"] };
}

export const viewport: Viewport = { colorScheme: "dark", themeColor: "#0b0b0d" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The homepage's opening script marks this element before React starts.
    <html lang="en" className={`${fontVariables} h-full antialiased`} suppressHydrationWarning>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
