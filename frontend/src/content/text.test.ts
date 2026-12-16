import { expect, test } from "vitest";
import { en } from "./en";
import { LANGUAGES, languageOf, ownName } from "./languages";
import { makeText, WORDS, wrongPlaceholders } from "./text";

test("every language has every text, with the same placeholders", () => {
  for (const language of LANGUAGES) {
    for (const key of Object.keys(en)) expect(WORDS[language][key], `${language} ${key}`).toBeTruthy();
    for (const [key, text] of Object.entries(WORDS[language])) expect(wrongPlaceholders(key, text), `${language} ${key}`).toEqual([]);
  }
});

test("numbers take the right form in each language", () => {
  const forms = (language: "en" | "hy" | "ru") => [1, 2, 5, 21].map((count) => makeText(language).plural("projects.stars", count));
  expect(forms("en")).toEqual(["1 star", "2 stars", "5 stars", "21 stars"]);
  expect(forms("ru")).toEqual(["1 звезда", "2 звезды", "5 звёзд", "21 звезда"]);
  expect(forms("hy")).toEqual(["1 աստղ", "2 աստղ", "5 աստղ", "21 աստղ"]);
});

test("a text changed in Admin wins, and placeholders are filled in", () => {
  const text = makeText("en", { "leetcode.of": "out of {count}" });
  expect(text.t("leetcode.of", { count: 1234 })).toBe("out of 1,234");
  expect(text.around("projects.changed", "when")).toEqual(["Last change ", ""]);
});

test("lost and made-up placeholders are found", () => {
  expect(wrongPlaceholders("leetcode.partial", "Showing {listed} of them")).toEqual(["{total}"]);
  expect(wrongPlaceholders("hero.title", "Hello {name}")).toEqual(["{name}"]);
  expect(wrongPlaceholders("resume.work.one", "One job")).toEqual([]);
});

test("a country leads to its main language", () => {
  expect(["AM", "RU", "US", "DE", "ZZ"].map(languageOf)).toEqual(["hy", "ru", "en", "de", undefined]);
  expect(ownName("de")).toBe("Deutsch");
});
