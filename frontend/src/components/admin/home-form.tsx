"use client";

import { useEffect, useId, useState, type ChangeEvent, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { en } from "@/content/en";
import { HOME_TEXTS, type HomeText } from "@/content/home-texts";
import { adminFetch, AdminError, showChanges } from "@/lib/admin-api";
import type { HomeButton, HomeSettings } from "@/lib/home";
import { Field, fieldStyle, PrimaryButton, TextArea } from "./ui";

type Texts = Partial<Record<HomeText, string>>;

export function HomeForm() {
  const [home, setHome] = useState<HomeSettings>();
  const [saved, setSaved] = useState<Texts>({});
  const [typed, setTyped] = useState<Texts>({});
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  useEffect(() => {
    Promise.all([adminFetch<HomeSettings>("/home"), adminFetch<Texts>("/text")]).then(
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
  const textField = (key: HomeText) => ({
    value: typed[key] ?? saved[key] ?? HOME_TEXTS[key],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const { value } = event.target;
      setNotice(undefined);
      setTyped((current) => ({ ...current, [key]: value }));
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(undefined);
    try {
      await adminFetch("/home", { method: "PUT", json: home });
      // An original text isn't a change, so it isn't stored as one.
      const changes = Object.entries(typed).map(([key, text]) => [key, text.trim() === HOME_TEXTS[key as HomeText] ? "" : text.trim()]);
      if (changes.length > 0) await adminFetch("/text", { method: "PUT", json: Object.fromEntries(changes) });
      setSaved(await adminFetch<Texts>("/text"));
      setTyped({});
      setNotice({ text: await showChanges() });
    } catch (error) {
      setNotice({ text: error instanceof AdminError && error.status === 401 ? "Not saved: you've been signed out." : "Not saved. Try again in a moment.", bad: true });
    }
  }

  if (!home) return <p role="status" className="pt-8">{notice?.text ?? "Loading…"}</p>;
  const headline = textField("hero.title");
  const whatTitle = textField("what.title");
  const exploreTitle = textField("explore.title");
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-14 pt-8">
      <p className="text-ash">Empty a text to get the original back.</p>

      <Section title="Top of the page">
        <Field
          label="Headline"
          maxLength={80}
          hint={`The browser tab and search results show “${en.site.title}: ${headline.value.trim() || HOME_TEXTS["hero.title"]}”.`}
          {...headline}
        />
        <Part label="Show the subheadline" shown={home.showText} onShow={(showText) => changeHome({ showText })}>
          <TextArea label="Subheadline" rows={3} maxLength={400} {...textField("hero.text")} />
        </Part>
        <ButtonPart label="Show the main button" button={home.primary} text={textField("hero.primary")} onChange={(primary) => changeHome({ primary })} />
        <ButtonPart label="Show the second button" button={home.secondary} text={textField("hero.secondary")} onChange={(secondary) => changeHome({ secondary })} />
      </Section>

      <Section title="What Arkos is">
        <Field label="Section title" maxLength={80} {...whatTitle} />
        <TextArea label="Introduction" rows={3} maxLength={600} {...textField("what.text")} />
        {([1, 2, 3] as const).map((number) => (
          <div key={number} className="space-y-4 border-t border-gold/20 pt-5">
            <Field label={`Point ${number}`} maxLength={60} {...textField(`what.${number}.title`)} />
            <TextArea label={`Text of point ${number}`} rows={2} maxLength={300} {...textField(`what.${number}.text`)} />
          </div>
        ))}
      </Section>

      <Section title="See for yourself">
        <Field label="Title of the page list" maxLength={80} {...exploreTitle} />
        {en.nav.pages.map(({ name, label }) => (
          <Field key={name} label={`Line beside ${label}`} maxLength={120} {...textField(`page.${name}.summary`)} />
        ))}
      </Section>

      <Section title="Names beside the dots">
        <p className="text-ash">The dots at the right edge of the homepage show these. An empty one shows the title of its card.</p>
        {([["card.hero", "First card", headline], ["card.what", "Second card", whatTitle], ["card.explore", "Third card", exploreTitle]] as const).map(
          ([key, label, title]) => (
            <Field key={key} label={label} maxLength={20} placeholder={title.value.trim()} {...textField(key)} />
          ),
        )}
      </Section>

      <Section title="Search engines">
        <TextArea label="Description of the site" rows={3} maxLength={300} hint="Search engines can show this under the title. Visitors don't see it on the site." {...textField("site.description")} />
      </Section>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-5 border-t border-gold/20 bg-ink py-4">
        <PrimaryButton type="submit">Save</PrimaryButton>
        <p role="status" className={`text-sm ${notice?.bad ? "text-red-300" : "text-amber"}`}>
          {notice?.text}
        </p>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-6">
      <h2 className="text-2xl font-medium">{title}</h2>
      {children}
    </section>
  );
}

type PartProps = { label: string; shown: boolean; onShow: (shown: boolean) => void; children: ReactNode };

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

type ButtonPartProps = { label: string; button: HomeButton; text: ComponentProps<"input">; onChange: (button: HomeButton) => void };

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
          <optgroup label="Pages">
            {en.nav.pages.map(({ name, label: page }) => (
              <option key={name} value={name}>
                {page}
              </option>
            ))}
          </optgroup>
          <optgroup label="Sections of the homepage">
            <option value="what">What Arkos is</option>
            <option value="explore">See for yourself</option>
          </optgroup>
        </select>
      </div>
    </Part>
  );
}
