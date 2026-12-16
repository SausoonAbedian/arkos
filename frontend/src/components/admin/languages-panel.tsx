"use client";

import { useEffect, useState } from "react";
import { LocalTime } from "@/components/tracked/local-time";
import { rememberLanguage } from "@/components/language/choice";
import { isLanguage, LANGUAGES, LANGUAGES_ON, ownName, type Language, type Words } from "@/content/languages";
import { WORDS, wrongPlaceholders } from "@/content/text";
import { adminFetch, showChanges } from "@/lib/admin-api";
import { countryName } from "@/lib/visits";
import { englishNow, loadTexts, OutdatedNote, saveTexts, type AdminTexts } from "./texts";
import { fieldStyle, PrimaryButton, QuietButton } from "./ui";

type Request = { language: string; country: string; chosen: number; fromCountry: number; lastDay: string };
type Languages = { offered: string[]; requests: Request[] };
const ENGLISH_NAMES: Record<Language, string> = { en: "English", hy: "Armenian", ru: "Russian" };

export function LanguagesPanel() {
  const [languages, setLanguages] = useState<Languages>();
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  useEffect(() => {
    adminFetch<Languages>("/languages").then(setLanguages, () => setNotice({ text: "The languages can't be loaded. Reload the page to try again.", bad: true }));
  }, []);

  async function offer(language: Language, on: boolean) {
    const before = languages!;
    const offered = on ? [...before.offered, language] : before.offered.filter((code) => code !== language);
    setLanguages({ ...before, offered });
    try {
      await adminFetch("/languages", { method: "PUT", json: { offered } });
      setNotice({ text: on ? `Visitors are now offered ${ENGLISH_NAMES[language]}.` : `${ENGLISH_NAMES[language]} is no longer offered.` });
    } catch {
      setLanguages(before);
      setNotice({ text: "Not saved. Try again in a moment.", bad: true });
    }
  }

  return (
    <div className="max-w-4xl space-y-14 pt-8 pb-24">
      <p role="status" className={`min-h-5 text-sm ${notice?.bad ? "text-red-300" : "text-amber"}`}>
        {notice?.text}
      </p>
      {languages && (
        <>
          <section>
            <h2 className="text-2xl font-medium">Offered to visitors</h2>
            <p className="mt-3 max-w-2xl text-ash">
              Visitors from a country whose language is on are asked if they&apos;d like it. Switch one on once its texts are ready. Anything not translated yet shows in English.
            </p>
            <ul className="mt-5">
              {LANGUAGES.map((language) => (
                <li key={language} className="flex flex-wrap items-center justify-between gap-4 border-t border-gold/20 py-3.5">
                  <label className="flex items-center gap-3 text-lg">
                    <input
                      type="checkbox"
                      className="size-4.5 accent-amber"
                      checked={languages.offered.includes(language)}
                      disabled={language === "en"}
                      onChange={(event) => offer(language, event.target.checked)}
                    />
                    {ENGLISH_NAMES[language]}
                    {language === "en" && <span className="text-sm text-ash">always on</span>}
                  </label>
                  <QuietButton
                    onClick={() => {
                      rememberLanguage(language);
                      open("/", "_blank", "noopener");
                    }}
                  >
                    See the site in {ENGLISH_NAMES[language]}
                  </QuietButton>
                </li>
              ))}
            </ul>
          </section>
          <Requests requests={languages.requests} />
        </>
      )}
      <FixedTexts />
    </div>
  );
}

function Requests({ requests }: { requests: Request[] }) {
  return (
    <section>
      <h2 className="text-2xl font-medium">Languages people wanted</h2>
      {requests.length === 0 ? (
        <p className="mt-3 text-ash">None yet. This fills up when someone looks for a language the site doesn&apos;t have, or comes from a country where it&apos;s spoken.</p>
      ) : (
        <table aria-label="Languages people wanted" className="mt-4 w-full text-left tabular-nums">
          <thead className="border-b border-gold/25 text-sm text-ash">
            <tr>
              {["Language", "Country", "Asked for it", "From the country", "Last time"].map((title, i) => (
                <th key={title} scope="col" className={`py-2.5 font-normal ${i === 2 || i === 3 ? "text-right" : i === 4 ? "pl-8" : ""}`}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {requests.map(({ language, country, chosen, fromCountry, lastDay }) => (
              <tr key={language + country} className="border-b border-gold/15">
                <th scope="row" className="py-2.5 font-normal">
                  {new Intl.DisplayNames("en", { type: "language" }).of(language)} <span className="text-ash">{ownName(language)}</span>
                </th>
                <td className="py-2.5">{countryName(country)}</td>
                <td className="py-2.5 text-right">{chosen}</td>
                <td className="py-2.5 text-right">{fromCountry}</td>
                <td className="py-2.5 pl-8 text-ash">
                  <LocalTime at={lastDay} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** The name of the part of the site a text belongs to, from the first word of its key. */
const PARTS: Record<string, string> = {
  site: "Browser tab and search results", nav: "Menu", page: "Page names", hero: "Homepage: top", what: "Homepage: what Arkos is", explore: "Homepage: links", resume: "Resume",
  about: "About", tracked: "Projects and LeetCode: last update", projects: "Projects", leetcode: "LeetCode", language: "Language menu", missing: "Page not found", error: "Page that can't load", footer: "Footer",
};

export function FixedTexts() {
  const [language, setLanguage] = useState<Language>("en");
  return (
    <section className={LANGUAGES_ON ? "" : "max-w-4xl pt-8 pb-24"}>
      <h2 className="text-2xl font-medium">Fixed texts</h2>
      <p className="mt-3 max-w-2xl text-ash">
        The words that aren&apos;t in the resume or About. Leave a field empty to use the original. Words in {"{braces}"} are filled in by the site and must stay.
      </p>
      <label hidden={!LANGUAGES_ON} className="mt-5 block max-w-xs">
        <span className="mb-1.5 block text-sm text-ivory/85">Texts in</span>
        <select value={language} onChange={(event) => isLanguage(event.target.value) && setLanguage(event.target.value)} className={fieldStyle}>
          {LANGUAGES.map((code) => (
            <option key={code} value={code}>
              {ENGLISH_NAMES[code]}
            </option>
          ))}
        </select>
      </label>
      {/* Starts afresh for each language, so a change never ends up in the wrong one. */}
      <TextsForm key={language} language={language} />
    </section>
  );
}

function TextsForm({ language }: { language: Language }) {
  const [saved, setSaved] = useState<AdminTexts>();
  const [onlyOutdated, setOnlyOutdated] = useState(false);
  const [typed, setTyped] = useState<Words>({});
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  useEffect(() => {
    loadTexts(language).then(setSaved, () => setNotice({ text: "The texts can't be loaded. Reload the page to try again.", bad: true }));
  }, [language]);
  if (!saved) return <p role="status" className="mt-6">{notice?.text ?? "Loading…"}</p>;

  const original = WORDS[language];
  const wanted = search.trim().toLowerCase();
  const outdated = saved.outdated.filter((key) => key in original);
  const keys = Object.keys(original).filter(
    (key) =>
      (LANGUAGES_ON || !key.startsWith("language.")) &&
      (!onlyOutdated || outdated.includes(key)) &&
      (wanted === "" || [key, original[key], englishNow(key, saved.english), saved.texts[key], typed[key]].some((text) => text?.toLowerCase().includes(wanted))),
  );
  const type = (key: string, text: string) => {
    setNotice(undefined);
    setTyped({ ...typed, [key]: text });
  };
  const problem = (key: string) => {
    const wrong = typed[key]?.trim() ? wrongPlaceholders(key, typed[key]) : [];
    return wrong.length > 0 ? `Check ${wrong.join(" and ")}: the words in braces must be the same as in the original.` : undefined;
  };
  const broken = Object.keys(typed).some(problem);

  async function save() {
    try {
      await saveTexts(language, typed);
      setSaved(await loadTexts(language));
      setTyped({});
      setNotice({ text: await showChanges() });
    } catch {
      setNotice({ text: "Not saved. Try again in a moment.", bad: true });
    }
  }

  return (
    <div className="mt-6">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-4 border-b border-gold/20 bg-ink py-3">
        <input type="search" aria-label="Search the texts" placeholder="Search the texts" value={search} onChange={(event) => setSearch(event.target.value)} className={`${fieldStyle} max-w-xs`} />
        <PrimaryButton onClick={save} disabled={Object.keys(typed).length === 0 || broken}>
          Save texts
        </PrimaryButton>
        {(outdated.length > 0 || onlyOutdated) && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-amber" checked={onlyOutdated} onChange={(event) => setOnlyOutdated(event.target.checked)} />
            Only what needs translating ({outdated.length})
          </label>
        )}
        <p role="status" className={`text-sm ${notice?.bad ? "text-red-300" : "text-amber"}`}>
          {notice?.text}
        </p>
      </div>
      {keys.map((key, i) => {
        const part = key.split(".")[0];
        const error = problem(key);
        return (
          <div key={key}>
            {part !== keys[i - 1]?.split(".")[0] && <h3 className="pt-8 pb-1 text-lg font-medium">{PARTS[part] ?? part}</h3>}
            <div className="grid gap-x-8 gap-y-2 border-b border-gold/10 py-3 sm:grid-cols-2">
              <p id={`original-${key}`} lang={language} className="text-ash">
                {language !== "en" && (
                  <span lang="en" className="block text-ivory/85">
                    {englishNow(key, saved.english)}
                  </span>
                )}
                {original[key]}
              </p>
              <div>
                <textarea
                  aria-label={`Your text for: ${original[key]}`}
                  aria-invalid={error ? true : undefined}
                  lang={language}
                  rows={1}
                  maxLength={2000}
                  value={typed[key] ?? saved.texts[key] ?? ""}
                  onChange={(event) => type(key, event.target.value)}
                  className={`${fieldStyle} field-sizing-content py-2!`}
                />
                {error && <p className="mt-1 text-sm text-red-300">{error}</p>}
                {outdated.includes(key) && typed[key] === undefined && <OutdatedNote language={language} textKey={key} saved={saved} onKeep={(text) => type(key, text)} />}
              </div>
            </div>
          </div>
        );
      })}
      {keys.length === 0 && <p className="py-6 text-ash">No text matches.</p>}
    </div>
  );
}
