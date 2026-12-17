"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LocalTime } from "@/components/tracked/local-time";
import { adminFetch, AdminError, showChanges } from "@/lib/admin-api";
import { QuietButton } from "./ui";
import { useTrackers } from "./use-trackers";

type Repository = { id: number; name: string; description: string | null; isFork: boolean; isArchived: boolean; pushedAt: string; position: number | null };

/** Which repositories visitors see, and in what order. Every change is saved and public at once. */
export function ProjectsPicker() {
  const { trackers } = useTrackers();
  const [repositories, setRepositories] = useState<Repository[]>();
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>();

  const load = useCallback(() => adminFetch<Repository[]>("/projects").then(setRepositories, () => setNotice({ text: "The repositories can't be loaded. Reload the page to try again.", bad: true })), []);
  // Again after each refresh, which may have found new ones.
  const updatedAt = trackers?.gitHub.updatedAt;
  useEffect(() => void load(), [load, updatedAt]);

  if (!repositories || !trackers) return <p role="status" className="pt-8">{notice?.text ?? "Loading…"}</p>;
  if (!trackers.gitHubUser) {
    return (
      <p className="pt-8">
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

  async function save(next: Repository[]) {
    const before = repositories;
    const ids = next.map(({ id }) => id);
    setRepositories([...next.map((repository, position) => ({ ...repository, position })), ...before!.filter(({ id }) => !ids.includes(id)).map((repository) => ({ ...repository, position: null }))]);
    try {
      await adminFetch("/projects", { method: "PUT", json: { ids } });
      setNotice({ text: `Saved. ${await showChanges()}` });
    } catch (error) {
      setRepositories(before);
      const text = error instanceof AdminError && error.status === 422 ? error.problems[0].message : "Not saved. Try again in a moment.";
      setNotice({ text, bad: true });
    }
  }

  const move = (index: number, by: number) => {
    const next = [...shown];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    void save(next);
  };

  return (
    <div className="max-w-3xl space-y-12 pt-8 pb-24">
      <p role="status" className={`min-h-5 text-sm ${notice?.bad ? "text-red-300" : "text-amber"}`}>
        {notice?.text}
      </p>
      <section>
        <h2 className="text-2xl font-medium">On the site</h2>
        {shown.length === 0 && <p className="mt-3 text-ash">None yet, so visitors see that the page is being built. Add one from the list below.</p>}
        <ol aria-label="On the site" className="mt-4">
          {shown.map((repository, i) => (
            <Row key={repository.id} repository={repository}>
              <QuietButton aria-label={`Move ${repository.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                Up
              </QuietButton>
              <QuietButton aria-label={`Move ${repository.name} down`} disabled={i === shown.length - 1} onClick={() => move(i, 1)}>
                Down
              </QuietButton>
              <QuietButton aria-label={`Take ${repository.name} off the site`} onClick={() => save(shown.filter(({ id }) => id !== repository.id))}>
                Take off
              </QuietButton>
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
              <QuietButton aria-label={`Add ${repository.name} to the site`} onClick={() => save([...shown, repository])}>
                Add
              </QuietButton>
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
      <div className="flex gap-2">{children}</div>
    </li>
  );
}
