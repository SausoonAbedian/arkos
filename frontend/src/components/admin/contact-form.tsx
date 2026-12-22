"use client";

import { useEffect, useState, type FormEvent } from "react";
import { adminFetch, AdminError, showChanges } from "@/lib/admin-api";
import type { Contact } from "@/lib/content";
import { Field, PrimaryButton } from "./ui";
import type { Problem } from "./use-draft";
import { useUnsaved } from "./use-unsaved";

const FIELDS = [
  { name: "email", label: "Email address", type: "email", placeholder: "you@arkos.am" },
  { name: "linkedIn", label: "LinkedIn", type: "url", placeholder: "https://www.linkedin.com/in/…" },
  { name: "gitHub", label: "GitHub", type: "url", placeholder: "https://github.com/…" },
] as const;

export function ContactForm() {
  const [saved, setSaved] = useState<Contact>();
  const { typed, type, forget } = useUnsaved<Contact>("contact");
  const contact = saved && { ...saved, ...typed };
  const [problems, setProblems] = useState<Problem[]>([]);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  useEffect(() => {
    adminFetch<Contact>("/contact").then(setSaved, () => setNotice({ text: "This can't be loaded. Reload the page to try again.", bad: true }));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(undefined);
    setProblems([]);
    try {
      await adminFetch("/contact", { method: "PUT", json: contact });
      setSaved(contact);
      forget(typed);
      setNotice({ text: `Saved. ${await showChanges()}` });
    } catch (error) {
      if (error instanceof AdminError && error.status === 422) setProblems(error.problems);
      else setNotice({ text: error instanceof AdminError && error.status === 401 ? "Not saved: you've been signed out." : "Not saved. Try again in a moment.", bad: true });
    }
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-6">
      <p className="text-ash">Shown as three icons in the footer of every page. Leave one empty to hide its icon. These change at once, without publishing.</p>
      {saved &&
        contact &&
        FIELDS.map(({ name, ...field }) => (
          <Field
            key={name}
            {...field}
            value={contact[name] ?? ""}
            error={problems.find((problem) => problem.field === name)?.message}
            onChange={(event) => type(name, event.target.value.trim() || null, saved[name])}
          />
        ))}
      <p role="status" className={`text-sm empty:hidden ${notice?.bad ? "text-red-300" : "text-amber"}`}>
        {notice?.text}
      </p>
      <PrimaryButton type="submit" disabled={!contact}>
        Save
      </PrimaryButton>
    </form>
  );
}
