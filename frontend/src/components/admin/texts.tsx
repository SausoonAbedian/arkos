import type { Language, Words } from "@/content/languages";
import { WORDS } from "@/content/text";
import { adminFetch } from "@/lib/admin-api";

/** texts: changed in this language. english: changed in English. outdated: keys whose words here belong to an earlier English text. */
export type AdminTexts = { texts: Words; english: Words; outdated: string[] };

export const loadTexts = (language: Language) => adminFetch<AdminTexts>(`/text/${language}`);

/** An English text that's the original again isn't a change, so the original translations fit it too. */
export async function saveTexts(language: Language, typed: Words) {
  const changes = Object.entries(typed).map(([key, text]) => [key, language === "en" && text.trim() === WORDS.en[key] ? "" : text.trim()]);
  if (changes.length > 0) await adminFetch(`/text/${language}`, { method: "PUT", json: Object.fromEntries(changes) });
}

/** The English a text translates, as it is now. Number forms that English doesn't have translate its "other" form. */
export function englishNow(key: string, english: Words): string {
  const source = key in WORDS.en ? key : key.replace(/\.(few|many)$/, ".other");
  return english[source] ?? WORDS.en[source] ?? "";
}

type NoteProps = { language: Language; textKey: string; saved: AdminTexts; onKeep: (text: string) => void };

/** Shown under a translation whose English has changed since. */
export function OutdatedNote({ language, textKey, saved, onKeep }: NoteProps) {
  const english = englishNow(textKey, saved.english);
  // Once the original English is back, so is the original translation.
  const seen = textKey in saved.english || !(textKey in WORDS.en) ? english : WORDS[language][textKey];
  return (
    <p className="mt-1.5 text-sm text-amber">
      Needs translating. The English is now “{english}”{seen === english ? ", and visitors see that" : `, and visitors see “${seen}”`} until you save a translation.{" "}
      <button type="button" onClick={() => onKeep(saved.texts[textKey] ?? WORDS[language][textKey])} className="text-ivory underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
        This one still fits
      </button>
    </p>
  );
}
