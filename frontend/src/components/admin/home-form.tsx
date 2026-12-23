"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { en } from "@/content/en";
import { HOME_TEXTS, type HomeText } from "@/content/home-texts";
import { adminFetch, AdminError, showChanges } from "@/lib/admin-api";
import { Field, PrimaryButton, TextArea } from "./ui";
import { useUnsaved } from "./use-unsaved";

type Texts = Partial<Record<HomeText, string>>;

export function HomeForm() {
  const [saved, setSaved] = useState<Texts>();
  const { typed, type, forget } = useUnsaved<Texts>("home");
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  useEffect(() => {
    adminFetch<Texts>("/text").then(setSaved, () => setNotice({ text: "This can't be loaded. Reload the page to try again.", bad: true }));
  }, []);

  /** The top of the page can't do without either of them. */
  const textField = (key: HomeText, name: string) => {
    const shown = saved?.[key] ?? HOME_TEXTS[key];
    const value = typed[key] ?? shown;
    return {
      value,
      required: true,
      error: value.trim() === "" ? `The ${name} can't be empty.` : undefined,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setNotice(undefined);
        type(key, event.target.value, shown);
      },
    };
  };
  const headline = textField("hero.title", "headline");
  const subheadline = textField("hero.text", "subheadline");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (headline.error || subheadline.error) {
      event.currentTarget.querySelector<HTMLElement>("[aria-invalid]")?.focus();
      return setNotice({ text: "Not saved: something is still empty.", bad: true });
    }
    setNotice(undefined);
    try {
      // An original text isn't a change, so it isn't stored as one.
      const changes = Object.entries(typed).map(([key, text]) => [key, text.trim() === HOME_TEXTS[key as HomeText] ? "" : text.trim()]);
      if (changes.length > 0) await adminFetch("/text", { method: "PUT", json: Object.fromEntries(changes) });
      setSaved(await adminFetch<Texts>("/text"));
      forget(typed);
      setNotice({ text: `Saved. ${await showChanges()}` });
    } catch (error) {
      setNotice({ text: error instanceof AdminError && error.status === 401 ? "Not saved: you've been signed out." : "Not saved. Try again in a moment.", bad: true });
    }
  }

  if (!saved) return <p role="status">{notice?.text ?? "Loading…"}</p>;
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-14">
      <section className="space-y-6">
        <h2 className="text-2xl font-medium">Top of the page</h2>
        <Field
          label="Headline"
          maxLength={80}
          hint={`The browser tab shows “${en.site.title}: ${headline.value.trim()}”.`}
          {...headline}
        />
        <TextArea label="Subheadline" rows={3} maxLength={400} {...subheadline} />
      </section>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-5 border-t border-gold/20 bg-ink py-4">
        <PrimaryButton type="submit">Save</PrimaryButton>
        <p role="status" className={`text-sm ${notice?.bad ? "text-red-300" : "text-amber"}`}>
          {notice?.text}
        </p>
      </div>
    </form>
  );
}
