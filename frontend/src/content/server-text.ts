import { cacheLife } from "next/cache";
import { lang } from "next/root-params";
import { backendUrl } from "@/lib/backend";
import { DEFAULT_LANGUAGE, isLanguage, type Language, type Words } from "./languages";
import { makeText, type Text } from "./text";

/** Texts changed in Admin. Kept for half a minute, so pages stay as fast as if there were none. */
async function changedIn(language: Language): Promise<Words> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 30, expire: 3600 });
  try {
    const response = await fetch(backendUrl(`/api/text/${language}`), { signal: AbortSignal.timeout(3000) });
    return response.ok ? ((await response.json()) as Words) : {};
  } catch {
    // While the site is being built there is no API yet. The original texts do fine.
    return {};
  }
}

export async function getLanguage(): Promise<Language> {
  const code = await lang();
  return isLanguage(code) ? code : DEFAULT_LANGUAGE;
}

/** The words for the page being made. In the browser, use `useText` instead. */
export async function getText(): Promise<Text> {
  const language = await getLanguage();
  return makeText(language, await changedIn(language));
}
