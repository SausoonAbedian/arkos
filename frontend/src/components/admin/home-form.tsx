"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { isLanguage, LANGUAGES, LANGUAGES_ON, type Language, type TextKey, type Words } from "@/content/languages";
import { WORDS } from "@/content/text";
import { adminFetch, AdminError, showChanges } from "@/lib/admin-api";
import type { HomeButton, HomeSettings } from "@/lib/home";
import { loadTexts, OutdatedNote, saveTexts, type AdminTexts } from "./texts";
import { Field, fieldStyle, PrimaryButton, TextArea } from "./ui";

const LANGUAGE_LABELS: Record<Language, string> = { en: "English", hy: "Armenian", ru: "Russian" };

const TARGETS = [
  {
    label: "Pages",
    places: [
      { target: "about", label: "About" },
      { target: "resume", label: "Resume" },
      { target: "projects", label: "Projects" },
      { target: "leetcode", label: "LeetCode" },
    ],
  },
  {
    label: "Sections of the homepage",
    places: [
      { target: "what", label: "What Arkos is" },
      { target: "explore", label: "See for yourself" },
    ],
  },
];

const KEYS = ["hero.title", "hero.text", "hero.primary", "hero.secondary"] as const satisfies TextKey[];
const NOTHING: Record<Language, Words> = { en: {}, hy: {}, ru: {} };

async function loadAllTexts(): Promise<Record<Language, AdminTexts>> {
  const [en, hy, ru] = await Promise.all(LANGUAGES.map(loadTexts));
  return { en, hy, ru };
}

export function HomeForm() {
  const [home, setHome] = useState<HomeSettings>();
  const [saved, setSaved] = useState<Record<Language, AdminTexts>>();
  const [typed, setTyped] = useState(NOTHING);
  const [language, setLanguage] = useState<Language>("en");
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  useEffect(() => {
    Promise.all([adminFetch<HomeSettings>("/home"), loadAllTexts()]).then(
      ([settings, texts]) => {
        setSaved(texts);
        setHome(settings);
      },
      () => setNotice({ text: "This can't be loaded. Reload the page to try again.", bad: true }),
    );
  }, []);

  const changeHome = (change: Partial<HomeSettings>) => {
    setNotice(undefined);
    setHome({ ...home!, ...change });
  };
  const type = (key: TextKey, text: string) => {
    setNotice(undefined);
    setTyped((current) => ({ ...current, [language]: { ...current[language], [key]: text } }));
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(undefined);
    try {
      await adminFetch("/home", { method: "PUT", json: home });
      // English goes first, so translations typed along with it belong to the new text.
      for (const code of LANGUAGES) await saveTexts(code, typed[code]);
      setSaved(await loadAllTexts());
      setTyped(NOTHING);
      setNotice({ text: await showChanges() });
    } catch (error) {
      setNotice({ text: error instanceof AdminError && error.status === 401 ? "Not saved: you've been signed out." : "Not saved. Try again in a moment.", bad: true });
    }
  }

  if (!home || !saved) return <p role="status" className="pt-8">{notice?.text ?? "Loading…"}</p>;
  const textField = (key: TextKey) => ({
    lang: language,
    value: typed[language][key] ?? saved[language].texts[key] ?? WORDS[language][key],
    onChange: (event: { target: { value: string } }) => type(key, event.target.value),
  });
  const note = (key: TextKey) =>
    saved[language].outdated.includes(key) && typed[language][key] === undefined ? (
      <OutdatedNote language={language} textKey={key} saved={saved[language]} onKeep={(text) => type(key, text)} />
    ) : null;
  const toTranslate = (code: Language) => KEYS.filter((key) => saved[code].outdated.includes(key)).length;
  const waiting = LANGUAGES.filter((code) => toTranslate(code) > 0);
  const headline = textField("hero.title");
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-10 pt-8 pb-24">
      <div>
        <p className="text-ash">
          The top of the homepage.
          {LANGUAGES_ON &&
            " What shows and where the buttons lead is the same in every language. The words are separate. When you change the English, the other languages show it in English until you translate it."}{" "}
          Empty a text to get the original back.
        </p>
        <label hidden={!LANGUAGES_ON} className="mt-5 flex items-center gap-3">
          Words in
          <select value={language} onChange={(event) => isLanguage(event.target.value) && setLanguage(event.target.value)} className="border border-gold/35 bg-ink px-2 py-2 hover:border-gold">
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_LABELS[code]}
              </option>
            ))}
          </select>
        </label>
        {LANGUAGES_ON && waiting.length > 0 && (
          <p className="mt-3 text-sm text-amber">Needs translating: {waiting.map((code) => `${LANGUAGE_LABELS[code]} (${toTranslate(code)})`).join(", ")}.</p>
        )}
      </div>

      <div>
        <Field
          label="Headline"
          maxLength={80}
          hint={`The browser tab and search results show “${saved[language].texts["site.title"] ?? WORDS[language]["site.title"]}: ${headline.value.trim() || WORDS[language]["hero.title"]}”.`}
          {...headline}
        />
        {note("hero.title")}
      </div>

      <Part label="Show the subheadline" shown={home.showText} onShow={(showText) => changeHome({ showText })}>
        <TextArea label="Subheadline" rows={3} maxLength={400} {...textField("hero.text")} />
        {note("hero.text")}
      </Part>

      <ButtonPart label="Show the main button" button={home.primary} text={textField("hero.primary")} note={note("hero.primary")} onChange={(primary) => changeHome({ primary })} />
      <ButtonPart label="Show the second button" button={home.secondary} text={textField("hero.secondary")} note={note("hero.secondary")} onChange={(secondary) => changeHome({ secondary })} />

      <div className="flex flex-wrap items-center gap-5">
        <PrimaryButton type="submit">Save</PrimaryButton>
        <p role="status" className={`text-sm ${notice?.bad ? "text-red-300" : "text-amber"}`}>
          {notice?.text}
        </p>
      </div>
    </form>
  );
}

type PartProps = { label: string; shown: boolean; onShow: (shown: boolean) => void; children: React.ReactNode };

function Part({ label, shown, onShow, children }: PartProps) {
  return (
    <fieldset className="space-y-4 border-t border-gold/20 pt-5">
      <label className="flex items-center gap-3 text-lg">
        <input type="checkbox" className="size-4.5 accent-amber" checked={shown} onChange={(event) => onShow(event.target.checked)} />
        {label}
      </label>
      {shown && children}
    </fieldset>
  );
}

type ButtonPartProps = { label: string; button: HomeButton; text: React.ComponentProps<"input">; note: React.ReactNode; onChange: (button: HomeButton) => void };

function ButtonPart({ label, button, text, note, onChange }: ButtonPartProps) {
  const id = useId();
  return (
    <Part label={label} shown={button.show} onShow={(show) => onChange({ ...button, show })}>
      <Field label="Words on the button" maxLength={40} {...text} />
      {note}
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm text-ivory/85">
          Leads to
        </label>
        <select id={id} value={button.target} onChange={(event) => onChange({ ...button, target: event.target.value })} className={fieldStyle}>
          {TARGETS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.places.map((place) => (
                <option key={place.target} value={place.target}>
                  {place.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    </Part>
  );
}
