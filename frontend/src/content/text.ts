import { en } from "./en";
import { hy } from "./hy";
import { LOCALES, type Language, type PluralKey, type TextKey, type Words } from "./languages";
import { ru } from "./ru";

export const WORDS: Record<Language, Words> = { en, hy, ru };

type Values = Record<string, string | number>;

/** The words for one language, with numbers and dates written its way. Anything missing falls back to English. */
export function makeText(language: Language, changed: Words = {}) {
  const locale = LOCALES[language];
  const plurals = new Intl.PluralRules(locale);
  const number = new Intl.NumberFormat(language === "en" ? "en" : locale);
  const words = { ...WORDS[language], ...changed };

  const fill = (text: string, values: Values) =>
    text.replace(/\{(\w+)\}/g, (whole, name: string) => {
      const value = values[name];
      return value === undefined ? whole : typeof value === "number" ? number.format(value) : value;
    });
  const find = (key: string): string | undefined => words[key] ?? (en as Words)[key];
  const t = (key: TextKey, values: Values = {}) => fill(find(key) ?? key, values);

  return {
    language,
    locale,
    /** What was changed in Admin, to hand on from the server to the browser. */
    changed,
    number: (value: number) => number.format(value),
    t,
    /** The right form of a text for a number: "1 star", "2 stars", "5 звёзд". */
    plural: (key: PluralKey, count: number) => fill(find(`${key}.${plurals.select(count)}`) ?? find(`${key}.other`) ?? key, { count }),
    /** Around a value that isn't plain text, such as a date that the browser writes. */
    around: (key: TextKey, name: string, values: Values = {}): [before: string, after: string] => {
      const [before = "", after = ""] = t(key, values).split(`{${name}}`);
      return [before, after];
    },
  };
}

export type Text = ReturnType<typeof makeText>;

/** Names the placeholders a changed text has lost or made up, so a page never shows a gap or a brace. */
export function wrongPlaceholders(key: string, text: string): string[] {
  const names = (value: string) => new Set(value.match(/\{\w+\}/g) ?? []);
  const expected = names((en as Words)[key] ?? (en as Words)[key.replace(/\.(few|many)$/, ".other")] ?? "");
  const found = names(text);
  // "One piece of work" doesn't need its number.
  const optional = key.endsWith(".one");
  return [...[...expected].filter((name) => !found.has(name) && !optional), ...[...found].filter((name) => !expected.has(name) && !(optional && name === "{count}"))];
}
