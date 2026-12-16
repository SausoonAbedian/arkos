import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Arkos", description: "Arkos" };

export const viewport: Viewport = { colorScheme: "dark", themeColor: "#0b0b0d" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
