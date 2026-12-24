"use client";

import { useState } from "react";
import { LocalTime } from "@/components/tracked/local-time";
import { adminFetch, AdminError } from "@/lib/admin-api";
import { Field, PrimaryButton, QuietButton } from "./ui";
import { useLeetCode, type LeetCodeProblem, type LeetCodeState } from "./use-leetcode";

const PROBLEMS: Record<LeetCodeProblem, string> = {
  unreachable: "LeetCode didn't give a usable answer. The page keeps its last good numbers, and the next refresh tries again.",
  userNotFound: "LeetCode has no user with this name. The name is in the site's code.",
  rateLimited: "LeetCode asked to slow down. The next refresh tries again.",
  blocked: "LeetCode answered with its check for robots instead of data. The page keeps its last good numbers.",
  sessionExpired: "Your LeetCode session no longer works, so only public numbers are refreshed. Paste a fresh one below.",
  sessionOfAnotherUser: "The session belongs to a different LeetCode account than the one the site shows, so it isn't used.",
};

const FAILED = "LeetCode's state can't be loaded. Reload the page to try again.";

/** The one thing that is entered in Admin: the session is a secret, so it can't be in the site's code. */
export function LeetCodePanel() {
  const { state, failed, load } = useLeetCode();
  if (!state) {
    return <p role="status">{failed ? FAILED : "Loading…"}</p>;
  }
  return (
    <div className="max-w-2xl space-y-8 pb-24">
      <LastRefresh state={state} failed={failed} onAsked={load} />
      <SessionForm has={state.hasSession} onSaved={load} />
    </div>
  );
}

function LastRefresh({ state, failed, onAsked }: { state: LeetCodeState; failed: boolean; onAsked: () => Promise<void> }) {
  const running = state.running !== null;
  return (
    <section aria-label="Last refresh">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-xl font-medium">Last refresh</h2>
        <QuietButton disabled={!state.user || running} onClick={() => adminFetch("/leetcode/refresh", { method: "POST" }).catch(() => undefined).finally(onAsked)}>
          Refresh now
        </QuietButton>
      </div>
      <div role="status" className="mt-2 space-y-1.5 text-ash">
        {failed && <p className="text-red-300">{FAILED}</p>}
        {running ? (
          <p className="text-ivory">Refreshing…{state.running && ` Collecting submissions, problem ${state.running}.`}</p>
        ) : state.updatedAt ? (
          <p>
            Updated <LocalTime at={state.updatedAt} withTime />.
          </p>
        ) : (
          <p>Nothing collected yet.</p>
        )}
        {state.problem && !running && state.lastTriedAt && (
          <p className="text-red-300">
            {PROBLEMS[state.problem]} Last tried <LocalTime at={state.lastTriedAt} withTime />.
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

/** What to say about a save that failed. */
function explain(error: unknown): string {
  if (!(error instanceof AdminError)) return "Not saved. Try again in a moment.";
  return error.reason ?? (error.status === 401 ? "Not saved: you've been signed out." : "Not saved. Try again in a moment.");
}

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
      setError(explain(reason));
    }
  }

  return (
    <section aria-label="LeetCode session" className="border-t border-gold/25 pt-5">
      <h2 className="text-xl font-medium">LeetCode session</h2>
      <p className="mt-3 text-ivory/85">
        {has
          ? "A session is saved. It's encrypted and can't be shown again. Paste a new one when it expires."
          : "Optional. With it, the page shows every problem you've solved and all your submissions. Without it, only your last 20, growing from there."}
      </p>
      <p className="mt-3 text-ash">It opens your whole LeetCode account, so treat it like a password: paste it only here. It&apos;s sent to LeetCode and nowhere else, and it is never in a backup.</p>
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
          void send(() => adminFetch("/leetcode/session", { method: "PUT", json: { session } }), "Saved. Collecting now; the first time takes a few minutes.");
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
            <QuietButton onClick={() => send(() => adminFetch("/leetcode/session", { method: "DELETE" }), "Removed. What was collected stays.")}>Remove session</QuietButton>
          )}
          <p role="status" className="text-sm text-amber">
            {notice}
          </p>
        </div>
      </form>
    </section>
  );
}
