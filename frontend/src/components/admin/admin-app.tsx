"use client";

import { ChartColumn, DatabaseBackup, FileText, FolderGit2, Gauge, History, House, LogOut, Mail, RefreshCw, ScrollText, UserRound, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { adminFetch, AdminError } from "@/lib/admin-api";
import { AboutEditor } from "./about-editor";
import { BackupsPanel } from "./backups-panel";
import { ChangelogEditor } from "./changelog-editor";
import { ContactForm } from "./contact-form";
import { HomeForm } from "./home-form";
import { LogsPanel } from "./logs-panel";
import { PerformancePanel } from "./performance-panel";
import { ProjectsPicker } from "./projects-picker";
import { ResumeEditor } from "./resume-editor";
import { SignIn } from "./sign-in";
import { TrackersPanel } from "./trackers-panel";
import { IconButton, QuietButton } from "./ui";
import { VisitsPanel } from "./visits-panel";

type Session = { email: string };

type Area = { id: string; label: string; icon: LucideIcon; view: ReactNode };

/** The menu. A new page is one more line in its group; its id is what stands after # in the address. */
const MENU: { group: string; areas: Area[] }[] = [
  {
    // What visitors see.
    group: "Site",
    areas: [
      { id: "home", label: "Homepage", icon: House, view: <HomeForm /> },
      { id: "resume", label: "Resume", icon: FileText, view: <ResumeEditor /> },
      { id: "about", label: "About", icon: UserRound, view: <AboutEditor /> },
      { id: "projects", label: "Projects", icon: FolderGit2, view: <ProjectsPicker /> },
      { id: "changelog", label: "Changelog", icon: History, view: <ChangelogEditor /> },
      { id: "contact", label: "Contact", icon: Mail, view: <ContactForm /> },
    ],
  },
  {
    // How the site is doing.
    group: "Running",
    areas: [
      { id: "visits", label: "Visits", icon: ChartColumn, view: <VisitsPanel /> },
      { id: "performance", label: "Performance", icon: Gauge, view: <PerformancePanel /> },
      { id: "trackers", label: "Trackers", icon: RefreshCw, view: <TrackersPanel /> },
      { id: "logs", label: "Logs", icon: ScrollText, view: <LogsPanel /> },
      { id: "backups", label: "Backups", icon: DatabaseBackup, view: <BackupsPanel /> },
    ],
  },
];

const AREAS = MENU.flatMap(({ areas }) => areas);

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
  /** Only matters in a window under 1024 px, where the menu is folded away behind a button. Going to another area folds it again. */
  const [menuOpenIn, setMenuOpenIn] = useState<string>();
  const menuOpen = menuOpenIn === area.id;

  const check = useCallback(async () => {
    try {
      setSession(await adminFetch<Session>("/session"));
      setUnreachable(false);
    } catch (error) {
      if (error instanceof AdminError && error.status === 401) {
        // Staging and previews sign in by themselves. The live site has no such address, so there the form shows.
        setSession(await adminFetch<Session>("/automatic-sign-in", { method: "POST" }).catch(() => null));
      } else setUnreachable(true);
    }
  }, []);

  async function signOut() {
    try {
      await adminFetch("/sign-out", { method: "POST" });
      // Not asked again, or staging would sign in again at once.
      setSession(null);
    } catch {
      await check();
    }
  }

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
        <div className="mx-auto flex h-16 max-w-360 items-center gap-3.5 px-6">
          <QuietButton aria-expanded={menuOpen} aria-controls="admin-menu" onClick={() => setMenuOpenIn(menuOpen ? undefined : area.id)} className="aria-expanded:border-gold lg:hidden">
            Menu
          </QuietButton>
          <Link href="/" aria-label="Arkos, home" className="py-3">
            <Image src="/arkos-wordmark.svg" alt="" width={127} height={22} unoptimized priority />
          </Link>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-ash sm:inline">{session.email}</span>
            <IconButton icon={LogOut} label="Sign out" onClick={signOut} />
          </div>
        </div>
      </header>
      <div className="mx-auto w-full max-w-360 flex-1 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)]">
        {/* The line beside the menu runs down the whole page; the menu itself stays in view while the page scrolls. */}
        <div id="admin-menu" className={`border-gold/15 max-lg:border-b lg:border-r ${menuOpen ? "" : "max-lg:hidden"}`}>
          <nav aria-label="Admin" className="pt-6.5 pr-3.5 pb-10 pl-3 lg:sticky lg:top-0 lg:max-h-svh lg:overflow-y-auto">
            {MENU.map(({ group, areas }) => (
              <div key={group} className="not-first:mt-6.5">
                <h2 id={`admin-menu-${group}`} className="mx-3 mb-2 font-sans text-xs font-medium text-ash">
                  {group}
                </h2>
                <ul aria-labelledby={`admin-menu-${group}`}>
                  {areas.map(({ id, label, icon: Icon }) => (
                    <li key={id}>
                      <a
                        href={`#${id}`}
                        aria-current={id === area.id ? "page" : undefined}
                        onClick={() => {
                          setMenuOpenIn(undefined);
                          // The menu is in reach far down a long page too, and the next area starts at its top.
                          scrollTo({ top: 0, behavior: "instant" });
                        }}
                        className="group flex h-10 items-center gap-3 border-l-2 border-transparent px-3 font-display font-medium text-ivory/85 transition-colors hover:bg-white/4 hover:text-ivory aria-[current=page]:border-amber aria-[current=page]:bg-linear-to-r aria-[current=page]:from-amber/17 aria-[current=page]:to-amber/3 aria-[current=page]:text-ivory"
                      >
                        <Icon aria-hidden size={18} strokeWidth={1.75} className="shrink-0 text-ash group-aria-[current=page]:text-amber" />
                        {label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <main className="px-5 pt-6.5 sm:px-7">
          <h1 className="mb-4.5 font-display text-[1.625rem] font-medium">
            <span className="sr-only">Admin: </span>
            {area.label}
          </h1>
          {area.view}
        </main>
      </div>
    </>
  );
}
