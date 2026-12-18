import { Noto_Sans_Armenian, Oxanium, Tektur } from "next/font/google";

// Both have the cut corners of the logo. Oxanium is the calmer one, for everything that is read rather than glanced at.
// Armenian letters, such as in a name, fall through to Noto, because neither has them.
const text = Oxanium({ subsets: ["latin"], variable: "--font-oxanium" });
const display = Tektur({ subsets: ["latin"], variable: "--font-tektur" });
const armenian = Noto_Sans_Armenian({ subsets: ["armenian"], variable: "--font-armenian", preload: false });

export const fontVariables = `${text.variable} ${display.variable} ${armenian.variable}`;
