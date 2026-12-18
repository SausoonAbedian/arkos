import type { ReactNode } from "react";
import { PrimaryButton, QuietButton } from "./ui";
import type { Draft, SaveState } from "./use-draft";

const STATE_TEXT: Record<SaveState, string> = {
  loading: "Loading…",
  saved: "Draft saved",
  unsaved: "Saving soon…",
  saving: "Saving…",
  refused: "Not saved: something needs fixing",
  outdated: "Not saved: this page was changed in another window",
  offline: "Not saved: the server isn't answering. Trying again…",
  "signed-out": "Not saved: you've been signed out",
};

type SaveBarProps = { draft: Draft; state: SaveState; publishing: boolean; onLoad: () => void; onPublish: () => void; children?: ReactNode };

/** Stays in view above a page's editor: whether the draft is saved, whether visitors see it, and the button that publishes it. */
export function SaveBar({ draft, state, publishing, onLoad, onPublish, children }: SaveBarProps) {
  const upToDate = state === "saved" && draft.version === draft.publishedVersion;
  const publicState = draft.publishedVersion === 0 ? "Not published yet" : upToDate ? "Visitors see this version" : "Visitors see an older version";
  return (
    <div className="sticky top-0 z-20 -mx-5 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-gold/15 bg-ink/95 px-5 py-3 sm:-mx-8 sm:px-8">
      <p role="status" className="min-w-56 flex-1 text-sm">
        <span className={["refused", "outdated", "offline", "signed-out"].includes(state) ? "text-red-300" : ""}>{STATE_TEXT[state]}</span>
        <span className="text-ash"> · {publicState}</span>
      </p>
      {state === "outdated" && <QuietButton onClick={onLoad}>Load the newer version</QuietButton>}
      {children}
      <PrimaryButton onClick={onPublish} disabled={publishing || upToDate || state === "outdated" || state === "signed-out"}>
        {publishing ? "Publishing…" : "Publish"}
      </PrimaryButton>
    </div>
  );
}

/** Shown until the draft is there. */
export function LoadingDraft({ state, onLoad }: { state: SaveState; onLoad: () => void }) {
  return (
    <div className="flex items-center gap-4 py-10" role="status">
      {state === "loading" ? "Loading…" : "This page can't be loaded."}
      {state !== "loading" && <QuietButton onClick={onLoad}>Try again</QuietButton>}
    </div>
  );
}
