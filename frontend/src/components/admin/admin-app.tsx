"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { LANGUAGES_ON } from "@/content/languages";
import { adminFetch, AdminError } from "@/lib/admin-api";
import { ContactForm } from "./contact-form";
import { HomeForm } from "./home-form";
import { FixedTexts, LanguagesPanel } from "./languages-panel";
import { PageEditor } from "./page-editor";
import { ProjectsPicker } from "./projects-picker";
import { SignIn } from "./sign-in";
import { TrackersPanel } from "./trackers-panel";
import { QuietButton } from "./ui";
import { VisitsPanel } from "./visits-panel";

type Session = { email: string };

const AREAS = [
  { id: "resume", label: "Resume", view: <PageEditor key="resume" page="resume" /> },
  { id: "about", label: "About", view: <PageEditor key="about" page="about" /> },
  { id: "home", label: "Homepage", view: <HomeForm /> },
  { id: "projects", label: "Projects", view: <ProjectsPicker /> },
  { id: "trackers", label: "Trackers", view: <TrackersPanel /> },
  { id: "visits", label: "Visits", view: <VisitsPanel /> },
  LANGUAGES_ON ? { id: "languages", label: "Languages", view: <LanguagesPanel /> } : { id: "texts", label: "Texts", view: <FixedTexts /> },
  { id: "contact", label: "Contact", view: <ContactForm /> },
];

const onHashChange = (listener: () => void) => {
  addEventListener("hashchange", listener);
  return () => removeEventListener("hashchange", listener);
};

/** The open area is in the address, so a reload or the back button lands in the same place. */
function useArea() {
  const hash = useSyncExternalStore(onHashChange, () => location.hash.slice(1), () => "");
  return AREAS.find(({ id }) => id === hash) ?? AREAS[0];
}

export function AdminApp() {
  // undefined: still asking; null: signed out
  const [session, setSession] = useState<Session | null>();
  const [unreachable, setUnreachable] = useState(false);
  const area = useArea();

  const check = useCallback(async () => {
    try {
      setSession(await adminFetch<Session>("/session"));
      setUnreachable(false);
    } catch (error) {
      if (error instanceof AdminError && error.status === 401) setSession(null);
      else setUnreachable(true);
    }
  }, []);

  useEffect(() => {
    // Asks the server, then updates; nothing is set during the effect itself.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void check();
  }, [check]);

  if (unreachable) {
    return (
      <main className="flex min-h-svh flex-col items-center justify-center gap-5">
        <p>The server isn&apos;t answering.</p>
        <QuietButton onClick={check}>Try again</QuietButton>
      </main>
    );
  }
  if (session === undefined) return <main className="min-h-svh" aria-busy />;
  if (session === null) return <SignIn onSignedIn={check} />;

  return (
    <>
      <header className="border-b border-gold/15">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link href="/" aria-label="Arkos, home" className="py-3">
            <Image src="/arkos-wordmark.svg" alt="" width={127} height={22} unoptimized priority />
          </Link>
          <div className="flex items-center gap-5 text-sm">
            <span className="hidden text-ash sm:inline">{session.email}</span>
            <QuietButton onClick={() => adminFetch("/sign-out", { method: "POST" }).finally(check)}>Sign out</QuietButton>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-5 pt-8 sm:px-8">
        <h1 className="sr-only">Admin: {area.label}</h1>
        <nav aria-label="Admin" className="mb-4 flex flex-wrap gap-x-8 gap-y-2">
          {AREAS.map(({ id, label }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={id === area.id ? "page" : undefined}
              className={`border-b-2 pb-2 font-display text-2xl transition-colors ${id === area.id ? "border-amber" : "border-transparent text-ash hover:text-ivory"}`}
            >
              {label}
            </a>
          ))}
        </nav>
        {area.view}
      </main>
    </>
  );
}
