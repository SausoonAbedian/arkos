import { Geist, Noto_Sans_Armenian, Tektur } from "next/font/google";

// Together these cover English, Russian and Armenian. Armenian letters fall through to Noto,
// because neither Geist nor Tektur has them.
const text = Geist({ subsets: ["latin", "cyrillic"], variable: "--font-geist" });
const display = Tektur({ subsets: ["latin", "cyrillic"], variable: "--font-tektur" });
const armenian = Noto_Sans_Armenian({ subsets: ["armenian"], variable: "--font-armenian", preload: false });

export const fontVariables = `${text.variable} ${display.variable} ${armenian.variable}`;
