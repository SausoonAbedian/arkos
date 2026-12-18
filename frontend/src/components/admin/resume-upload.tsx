"use client";

import { useId, useState, type ChangeEvent } from "react";
import { decodeText, readResume, type ReadResume } from "@/lib/resume-markdown";
import { PrimaryButton, QuietButton } from "./ui";

/** Far more than any resume, and little enough to read in an instant. */
const LARGEST = 500_000;

type Upload = ReadResume & { file: string };

/** Reads a resume from a Markdown file. It's read here in the browser; only the draft it becomes is sent on. */
export function ResumeUpload({ replaces, onRead }: { replaces: boolean; onRead: (upload: Upload) => void }) {
  const id = useId();
  const [waiting, setWaiting] = useState<Upload>();
  const [failure, setFailure] = useState<string>();

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setFailure(undefined);
    setWaiting(undefined);
    const text = file.size <= LARGEST ? decodeText(new Uint8Array(await file.arrayBuffer())) : undefined;
    // So the same file can be chosen again after a change.
    input.value = "";
    if (!text?.trim()) return setFailure(`“${file.name}” isn't a Markdown file with a resume in it. Save your resume as text ending in .md and try again.`);
    const upload = { ...readResume(text), file: file.name };
    if (replaces) setWaiting(upload);
    else onRead(upload);
  }

  return (
    <div>
      <input id={id} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={read} className="peer sr-only" />
      <label
        htmlFor={id}
        className="inline-block cursor-pointer border border-gold/35 px-3 py-2 text-sm transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-amber hover:border-gold hover:text-amber"
      >
        Upload a Markdown file
      </label>
      <p role="alert" className="mt-2 text-sm text-red-300 empty:hidden">
        {failure}
      </p>
      {waiting && (
        <div role="group" aria-label="Replace the draft" className="mt-3 border border-gold/35 p-3 text-sm">
          <p>“{waiting.file}” will replace everything in this draft. Visitors keep seeing the published version until you publish.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              className="text-sm"
              onClick={() => {
                setWaiting(undefined);
                onRead(waiting);
              }}
            >
              Replace the draft
            </PrimaryButton>
            <QuietButton onClick={() => setWaiting(undefined)}>Cancel</QuietButton>
          </div>
        </div>
      )}
    </div>
  );
}
