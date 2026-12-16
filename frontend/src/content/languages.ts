import type { en } from "./en";

/**
 * Whether the site shows that it has other languages, to visitors and in Admin. While it's off everything is in
 * English, and the translations and requests wait where they are.
 */
export const LANGUAGES_ON: boolean = false;

/** The languages the site has words for. Which of them visitors are offered is decided in Admin. */
export const LANGUAGES = ["en", "hy", "ru"] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = "en";

export const isLanguage = (code: string | null | undefined): code is Language => LANGUAGES.some((language) => language === code);

/** Each in its own words, so people can find theirs whatever the page is in. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: "English", hy: "Հայերեն", ru: "Русский" };

/** How dates and numbers are written. */
export const LOCALES: Record<Language, string> = { en: "en-GB", hy: "hy-AM", ru: "ru-RU" };

export type TextKey = keyof typeof en;
type PluralForm = `${string}.${"few" | "many"}`;
/** Every text, plus the extra number forms some languages need. */
export type Translation = Record<TextKey, string> & Record<PluralForm, string>;
export type Words = Record<string, string>;

/** "projects.stars" for "projects.stars.one" and the others like it. */
export type PluralKey = TextKey extends infer Key ? (Key extends `${infer Base}.other` ? Base : never) : never;

/** The only thing the site stores on a visitor's device, and only once they choose. */
export const LANGUAGE_COOKIE = "arkos-language";

/** The offer, in the language being offered: the page around it is still in another one. */
export const OFFERS: Partial<Record<Language, { text: string; yes: string }>> = {
  hy: { text: "Այս կայքը հասանելի է նաև հայերեն։", yes: "Անցնել հայերենին" },
  ru: { text: "Этот сайт доступен и на русском языке.", yes: "Перейти на русский" },
};

/** Languages people can ask for. Choosing one is counted, so the most wanted can come next. */
export const OTHER_LANGUAGES = [
  "ar", "az", "be", "bg", "bn", "ca", "cs", "da", "de", "el", "es", "et", "fa", "fi", "fil", "fr", "he", "hi", "hr", "hu", "id", "it", "ja", "ka", "kk", "ko",
  "ku", "lt", "lv", "mn", "ms", "nl", "no", "pl", "pt", "ro", "sk", "sl", "sq", "sr", "sv", "sw", "ta", "tg", "th", "tr", "uk", "ur", "uz", "vi", "zh",
];

/** The main language of a country, from the browser's own data: "AM" gives "hy". */
export function languageOf(country: string): string | undefined {
  if (country === "ZZ") return undefined;
  try {
    return new Intl.Locale(`und-${country}`).maximize().language;
  } catch {
    return undefined;
  }
}

/** A language's name in that language, or in English if the browser doesn't know it. */
export function ownName(code: string): string {
  // Not every browser knows the name of Armenian in Armenian.
  if (isLanguage(code)) return LANGUAGE_NAMES[code];
  const name = (locale: string) => {
    try {
      return new Intl.DisplayNames(locale, { type: "language", fallback: "none" }).of(code);
    } catch {
      return undefined;
    }
  };
  const found = name(code) ?? name("en") ?? code;
  return found.charAt(0).toLocaleUpperCase(code) + found.slice(1);
}
