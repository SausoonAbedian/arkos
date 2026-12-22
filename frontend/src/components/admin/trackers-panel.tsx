"use client";

import { useState, type FormEvent } from "react";
import { LocalTime } from "@/components/tracked/local-time";
import { adminFetch, AdminError, showChanges } from "@/lib/admin-api";
import { everyWhile } from "@/lib/tracked";
import { Field, fieldStyle, PrimaryButton, QuietButton } from "./ui";
import type { Problem } from "./use-draft";
import { useTrackers, type TrackerProblem, type Trackers, type TrackerState } from "./use-trackers";
import { useUnsaved } from "./use-unsaved";

const INTERVALS = [30, 60, 180, 360, 720, 1440, 10080];

const PROBLEMS: Record<TrackerProblem, (site: string) => string> = {
  unreachable: (site) => `${site} didn't give a usable answer. The page keeps its last good numbers, and the next refresh tries again.`,
  userNotFound: (site) => `${site} has no user with this name. Check the spelling.`,
  rateLimited: (site) => `${site} asked to slow down. The next refresh tries again; a longer time between refreshes helps.`,
  blocked: (site) => `${site} answered with its check for robots instead of data. The page keeps its last good numbers.`,
  sessionExpired: () => "Your LeetCode session no longer works, so only public numbers are refreshed. Paste a fresh one below.",
  sessionOfAnotherUser: () => "The session belongs to a different LeetCode account than the username, so it isn't used.",
};

/** The message for a failed save, or the problems to show beside the fields. */
function explain(error: unknown): { message?: string; problems: Problem[] } {
  if (error instanceof AdminError && error.status === 422) return { problems: error.problems };
  return { problems: [], message: error instanceof AdminError && error.status === 401 ? "Not saved: you've been signed out." : "Not saved. Try again in a moment." };
}

export function TrackersPanel() {
  const { trackers, failed, load } = useTrackers();
  if (!trackers) {
    return (
      <p role="status">
        {failed ? "The trackers can't be loaded. Reload the page to try again." : "Loading…"}
      </p>
    );
  }
  return (
    <div className="max-w-2xl space-y-14 pb-24">
      <SettingsForm trackers={trackers} onSaved={load} />
      <div className="space-y-8">
        <h2 className="text-2xl font-medium">Last refresh</h2>
        <StatusRow site="GitHub" kind="github" user={trackers.gitHubUser} state={trackers.gitHub} onAsked={load} />
        <StatusRow site="LeetCode" kind="leetcode" user={trackers.leetCodeUser} state={trackers.leetCode} onAsked={load} />
      </div>
      {trackers.leetCodeUser && <SessionForm has={trackers.hasLeetCodeSession} onSaved={load} />}
    </div>
  );
}

function SettingsForm({ trackers, onSaved }: { trackers: Trackers; onSaved: () => Promise<void> }) {
  const [saved, setSaved] = useState({ gitHubUser: trackers.gitHubUser ?? "", leetCodeUser: trackers.leetCodeUser ?? "", intervalMinutes: trackers.intervalMinutes });
  const { typed, type, forget } = useUnsaved<typeof saved>("trackers");
  const form = { ...saved, ...typed };
  const [problems, setProblems] = useState<Problem[]>([]);
  const [notice, setNotice] = useState<string>();
  const error = (field: string) => problems.find((problem) => problem.field === field)?.message;
  const replaces = (trackers.gitHubUser && form.gitHubUser !== trackers.gitHubUser) || (trackers.leetCodeUser && form.leetCodeUser !== trackers.leetCodeUser);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setNotice(undefined);
    try {
      await adminFetch("/trackers", { method: "PUT", json: form });
      setSaved(form);
      forget(typed);
      setProblems([]);
      // Another username empties a card on the homepage.
      await showChanges();
      setNotice("Saved.");
      await onSaved();
    } catch (reason) {
      const { message, problems: found } = explain(reason);
      setProblems(found);
      setNotice(message);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <Field
        label="GitHub username"
        hint="Only your public repositories are ever read."
        value={form.gitHubUser}
        error={error("gitHubUser")}
        autoComplete="off"
        onChange={(event) => type("gitHubUser", event.target.value, saved.gitHubUser)}
      />
      <Field
        label="LeetCode username"
        value={form.leetCodeUser}
        error={error("leetCodeUser")}
        autoComplete="off"
        onChange={(event) => type("leetCodeUser", event.target.value, saved.leetCodeUser)}
      />
      <div>
        <label htmlFor="interval" className="mb-1.5 block text-sm text-ivory/85">
          How often to refresh
        </label>
        <select
          id="interval"
          value={form.intervalMinutes}
          onChange={(event) => type("intervalMinutes", Number(event.target.value), saved.intervalMinutes)}
          className={fieldStyle}
        >
          {INTERVALS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {everyWhile(minutes).replace(/^e/, "E")}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-sm text-ash">Both pages tell visitors this, and when they were last updated.</p>
      </div>
      {replaces && <p className="text-sm text-amber">Changing a username removes everything collected for the old one.</p>}
      <div className="flex items-center gap-5">
        <PrimaryButton type="submit">Save</PrimaryButton>
        <p role="status" className="text-sm text-amber">
          {notice}
        </p>
      </div>
    </form>
  );
}

type StatusRowProps = { site: string; kind: "github" | "leetcode"; user: string | null; state: TrackerState; onAsked: () => Promise<void> };

function StatusRow({ site, kind, user, state, onAsked }: StatusRowProps) {
  const running = state.running !== null;
  return (
    <section aria-label={site} className="border-t border-gold/25 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h3 className="text-xl font-medium">{site}</h3>
        <QuietButton disabled={!user || running} onClick={() => adminFetch(`/trackers/${kind}/refresh`, { method: "POST" }).finally(onAsked)}>
          Refresh now
        </QuietButton>
      </div>
      <div role="status" className="mt-2 space-y-1.5 text-ash">
        {!user && <p>Enter a username to start.</p>}
        {running && <p className="text-ivory">Refreshing…{state.running && ` Collecting submissions, problem ${state.running}.`}</p>}
        {user && !running && (
          <p>
            {state.updatedAt ? (
              <>
                Updated <LocalTime at={state.updatedAt} withTime />.
              </>
            ) : (
              "Nothing collected yet."
            )}
          </p>
        )}
        {state.problem && !running && state.lastTriedAt && (
          <p className="text-red-300">
            {PROBLEMS[state.problem](site)} Last tried <LocalTime at={state.lastTriedAt} withTime />.
          </p>
        )}
      </div>
    </section>
  );
}

const STEPS = [
  "Open leetcode.com in your browser and make sure you're signed in.",
  "Press F12 and choose the Application tab. In Firefox it's called Storage.",
  "Under Cookies, choose https://leetcode.com.",
  "Find LEETCODE_SESSION, double-click its value and copy all of it.",
  "Paste it below.",
];

function SessionForm({ has, onSaved }: { has: boolean; onSaved: () => Promise<void> }) {
  const [session, setSession] = useState("");
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  async function send(action: () => Promise<void>, done: string) {
    setError(undefined);
    setNotice(undefined);
    try {
      await action();
      setSession("");
      setNotice(done);
      await onSaved();
    } catch (reason) {
      const { message, problems } = explain(reason);
      setError(problems[0]?.message ?? message);
    }
  }

  return (
    <section aria-label="LeetCode session" className="border-t border-gold/25 pt-5">
      <h2 className="text-2xl font-medium">LeetCode session</h2>
      <p className="mt-3 text-ivory/85">
        {has
          ? "A session is saved. It's encrypted and can't be shown again. Paste a new one when it expires."
          : "Optional. With it, the page shows every problem you've solved and all your submissions. Without it, only your last 20, growing from there."}
      </p>
      <p className="mt-3 text-ash">It opens your whole LeetCode account, so treat it like a password: paste it only here. It&apos;s sent to LeetCode and nowhere else.</p>
      <details className="mt-5">
        <summary className="cursor-pointer text-amber">How to find it</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-ivory/85">
          {STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </details>
      <form
        className="mt-6 space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void send(() => adminFetch("/trackers/leetcode-session", { method: "PUT", json: { session } }), "Saved. Collecting now; the first time takes a few minutes.");
        }}
      >
        <Field
          label="LEETCODE_SESSION"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={session}
          error={error}
          onChange={(event) => setSession(event.target.value)}
        />
        <div className="flex flex-wrap items-center gap-4">
          <PrimaryButton type="submit" disabled={session.trim() === ""}>
            Save session
          </PrimaryButton>
          {has && (
            <QuietButton onClick={() => send(() => adminFetch("/trackers/leetcode-session", { method: "DELETE" }), "Removed. What was collected stays.")}>
              Remove session
            </QuietButton>
          )}
          <p role="status" className="text-sm text-amber">
            {notice}
          </p>
        </div>
      </form>
    </section>
  );
}
