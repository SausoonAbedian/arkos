import { lang } from "next/root-params";
import { getRemembered } from "@/lib/remembered";
import { DEFAULT_LANGUAGE, isLanguage, type Language, type Words } from "./languages";
import { makeText, type Text } from "./text";

export async function getLanguage(): Promise<Language> {
  const code = await lang();
  return isLanguage(code) ? code : DEFAULT_LANGUAGE;
}

/** The words for the page being made. In the browser, use `useText` instead. */
export async function getText(): Promise<Text> {
  const language = await getLanguage();
  return makeText(language, await getRemembered<Words>(`text/${language}`, {}));
}
