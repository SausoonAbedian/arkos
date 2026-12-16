"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { isLanguage, LANGUAGES, type Language, type TextKey, type Words } from "@/content/languages";
import { WORDS } from "@/content/text";
import { adminFetch, AdminError } from "@/lib/admin-api";
import type { HomeButton, HomeSettings } from "@/lib/home";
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

type Texts = Record<Language, Words>;
const NOTHING: Texts = { en: {}, hy: {}, ru: {} };

export function HomeForm() {
  const [home, setHome] = useState<HomeSettings>();
  const [saved, setSaved] = useState<Texts>(NOTHING);
  const [typed, setTyped] = useState<Texts>(NOTHING);
  const [language, setLanguage] = useState<Language>("en");
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  useEffect(() => {
    Promise.all([adminFetch<HomeSettings>("/home"), ...LANGUAGES.map((code) => adminFetch<Words>(`/text/${code}`))]).then(
      ([settings, en, hy, ru]) => {
        setSaved({ en, hy, ru } as Texts);
        setHome(settings as HomeSettings);
      },
      () => setNotice({ text: "This can't be loaded. Reload the page to try again.", bad: true }),
    );
  }, []);

  const changeHome = (change: Partial<HomeSettings>) => {
    setNotice(undefined);
    setHome({ ...home!, ...change });
  };
  const textField = (key: TextKey) => ({
    lang: language,
    value: typed[language][key] ?? saved[language][key] ?? WORDS[language][key],
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      setNotice(undefined);
      setTyped((current) => ({ ...current, [language]: { ...current[language], [key]: value } }));
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(undefined);
    try {
      await adminFetch("/home", { method: "PUT", json: home });
      for (const code of LANGUAGES) {
        // The original text doesn't need saving, so it keeps up if the original ever changes.
        const changes = Object.fromEntries(Object.entries(typed[code]).map(([key, text]) => [key, text.trim() === WORDS[code][key] ? "" : text.trim()]));
        if (Object.keys(changes).length === 0) continue;
        await adminFetch(`/text/${code}`, { method: "PUT", json: changes });
        setSaved((current) => ({ ...current, [code]: Object.fromEntries(Object.entries({ ...current[code], ...changes }).filter(([, text]) => text !== "")) }));
        setTyped((current) => ({ ...current, [code]: {} }));
      }
      setNotice({ text: "Saved. It shows within a minute." });
    } catch (error) {
      setNotice({ text: error instanceof AdminError && error.status === 401 ? "Not saved: you've been signed out." : "Not saved. Try again in a moment.", bad: true });
    }
  }

  if (!home) return <p role="status" className="pt-8">{notice?.text ?? "Loading…"}</p>;
  const headline = textField("hero.title");
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-10 pt-8 pb-24">
      <div>
        <p className="text-ash">The top of the homepage. What shows and where the buttons lead is the same in every language. The words are separate, so when you change one language, check the others. Empty a text to get the original back.</p>
        <label className="mt-5 flex items-center gap-3">
          Words in
          <select value={language} onChange={(event) => isLanguage(event.target.value) && setLanguage(event.target.value)} className="border border-gold/35 bg-ink px-2 py-2 hover:border-gold">
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_LABELS[code]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <Field
        label="Headline"
        maxLength={80}
        hint={`The browser tab and search results show “${saved[language]["site.title"] ?? WORDS[language]["site.title"]}: ${headline.value.trim() || WORDS[language]["hero.title"]}”.`}
        {...headline}
      />

      <Part label="Show the subheadline" shown={home.showText} onShow={(showText) => changeHome({ showText })}>
        <TextArea label="Subheadline" rows={3} maxLength={400} {...textField("hero.text")} />
      </Part>

      <ButtonPart label="Show the main button" button={home.primary} text={textField("hero.primary")} onChange={(primary) => changeHome({ primary })} />
      <ButtonPart label="Show the second button" button={home.secondary} text={textField("hero.secondary")} onChange={(secondary) => changeHome({ secondary })} />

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

type ButtonPartProps = { label: string; button: HomeButton; text: React.ComponentProps<"input">; onChange: (button: HomeButton) => void };

function ButtonPart({ label, button, text, onChange }: ButtonPartProps) {
  const id = useId();
  return (
    <Part label={label} shown={button.show} onShow={(show) => onChange({ ...button, show })}>
      <Field label="Words on the button" maxLength={40} {...text} />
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
