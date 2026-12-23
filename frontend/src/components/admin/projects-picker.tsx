"use client";

import { ChevronDown, ChevronUp, EyeOff, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { LocalTime } from "@/components/tracked/local-time";
import { adminFetch, AdminError, showChanges } from "@/lib/admin-api";
import { IconButton } from "./ui";
import { useTrackers } from "./use-trackers";

type Repository = { id: number; name: string; description: string | null; isFork: boolean; isArchived: boolean; pushedAt: string; position: number | null };

/** Which repositories visitors see, and in what order. Every change is saved and public at once. */
export function ProjectsPicker() {
  const { trackers } = useTrackers();
  const [repositories, setRepositories] = useState<Repository[]>();
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  /** The list as the server has it, to go back to when a change can't be saved. */
  const known = useRef<Repository[]>(undefined);
  /** Changes are saved one after another, or an earlier one could arrive last and win. */
  const queue = useRef(Promise.resolve());
  const changes = useRef(0);

  const take = useCallback((loaded: Repository[]) => {
    known.current = loaded;
    setRepositories(loaded);
  }, []);
  const load = useCallback(() => adminFetch<Repository[]>("/projects").then(take, () => setNotice({ text: "The repositories can't be loaded. Reload the page to try again.", bad: true })), [take]);
  // Again after each refresh, which may have found new ones.
  const updatedAt = trackers?.gitHub.updatedAt;
  useEffect(() => void load(), [load, updatedAt]);

  if (!repositories || !trackers) return <p role="status">{notice?.text ?? "Loading…"}</p>;
  if (!trackers.gitHubUser) {
    return (
      <p>
        Enter your GitHub username under{" "}
        <a href="#trackers" className="text-amber underline underline-offset-4">
          Trackers
        </a>{" "}
        first. Your public repositories then appear here.
      </p>
    );
  }

  const shown = repositories.filter(({ position }) => position !== null);
  const hidden = repositories.filter(({ position }) => position === null);

  function save(next: Repository[]) {
    const ids = next.map(({ id }) => id);
    const changed = [...next.map((repository, position) => ({ ...repository, position })), ...repositories!.filter(({ id }) => !ids.includes(id)).map((repository) => ({ ...repository, position: null }))];
    setRepositories(changed);
    const mine = ++changes.current;
    // Each change holds the whole order, so one that a newer one has overtaken needs no saving, and says nothing.
    const isLast = () => mine === changes.current;
    queue.current = queue.current.then(async () => {
      if (!isLast()) return;
      try {
        await adminFetch("/projects", { method: "PUT", json: { ids } });
        known.current = changed;
        const shown = await showChanges();
        if (isLast()) setNotice({ text: `Saved. ${shown}` });
      } catch (error) {
        if (!isLast()) return;
        setRepositories(known.current);
        const text = error instanceof AdminError && error.status === 422 ? error.problems[0].message : "Not saved. Try again in a moment.";
        setNotice({ text, bad: true });
      }
    });
  }

  const move = (index: number, by: number) => {
    const next = [...shown];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    save(next);
  };

  return (
    <div className="max-w-3xl space-y-12 pb-24">
      <p role="status" className={`mb-3 min-h-5 text-sm ${notice?.bad ? "text-red-300" : "text-amber"}`}>
        {notice?.text}
      </p>
      <section>
        <h2 className="text-2xl font-medium">On the site</h2>
        {shown.length === 0 && <p className="mt-3 text-ash">None yet, so visitors see that the page is being built. Add one from the list below.</p>}
        <ol aria-label="On the site" className="mt-4">
          {shown.map((repository, i) => (
            <Row key={repository.id} repository={repository}>
              <IconButton icon={ChevronUp} label={`Move ${repository.name} up`} disabled={i === 0} onClick={() => move(i, -1)} />
              <IconButton icon={ChevronDown} label={`Move ${repository.name} down`} disabled={i === shown.length - 1} onClick={() => move(i, 1)} />
              <IconButton icon={EyeOff} label={`Take ${repository.name} off the site`} onClick={() => save(shown.filter(({ id }) => id !== repository.id))} />
            </Row>
          ))}
        </ol>
      </section>
      <section>
        <h2 className="text-2xl font-medium">Your other public repositories</h2>
        {repositories.length === 0 && <p className="mt-3 text-ash">{trackers.gitHub.running !== null ? "Looking them up…" : "None found yet. Check Trackers for problems."}</p>}
        <ul aria-label="Your other public repositories" className="mt-4">
          {hidden.map((repository) => (
            <Row key={repository.id} repository={repository}>
              <IconButton icon={Plus} label={`Add ${repository.name} to the site`} onClick={() => save([...shown, repository])} />
            </Row>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Row({ repository, children }: { repository: Repository; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-gold/20 py-4">
      <div className="min-w-0 flex-1 basis-72">
        <p className="text-lg break-words">{repository.name}</p>
        <p className="text-sm text-ash">
          {repository.description && `${repository.description} · `}
          {repository.isFork && "Fork · "}
          {repository.isArchived && "Archived · "}
          Last change <LocalTime at={repository.pushedAt} />
        </p>
      </div>
      <div className="flex gap-1">{children}</div>
    </li>
  );
}
