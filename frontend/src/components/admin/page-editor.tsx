"use client";

import { useState } from "react";
import { AboutView } from "@/components/content/about-view";
import { ResumeView } from "@/components/content/resume-view";
import { TextProvider } from "@/components/language/text-provider";
import { isLanguage, LANGUAGES, LANGUAGES_ON, type Language } from "@/content/languages";
import { adminFetch, AdminError, downloadFile } from "@/lib/admin-api";
import type { Block, Contact, ContentBody, PageKey } from "@/lib/content";
import { BlockForm, HeaderForm } from "./block-form";
import { canHaveChildren, findBlock, insertBlock, moveBlock, newBlock, pathTo, removeBlock, stepBlock, updateBlock, type Step } from "./block-tree";
import { nameOf, Outline } from "./outline";
import { PrimaryButton, QuietButton } from "./ui";
import { useDraft, type SaveState } from "./use-draft";

const STARTERS: Record<PageKey, string[]> = {
  resume: ["Experience", "Education", "Projects", "Skills", "Languages"],
  about: ["What Arkos is for", "Who is behind it", "How we work"],
};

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

const STEPS: { step: Step; label: string }[] = [
  { step: "up", label: "Move up" },
  { step: "down", label: "Move down" },
  { step: "in", label: "Put inside the block above" },
  { step: "out", label: "Take out one level" },
];

export function PageEditor({ page }: { page: PageKey }) {
  const { draft, state, problems, change, save, publish, load, addPhoto } = useDraft(page);
  const [selected, setSelected] = useState<string | null>(null);
  const [language, setLanguage] = useState<Language>("en");
  const [preview, setPreview] = useState<Contact>();
  const [removed, setRemoved] = useState<{ name: string; body: ContentBody }>();
  const [notice, setNotice] = useState<string>();
  const [publishing, setPublishing] = useState(false);

  if (!draft) {
    return (
      <div className="flex items-center gap-4 py-10" role="status">
        {state === "loading" ? "Loading…" : "This page can't be loaded."}
        {state !== "loading" && <QuietButton onClick={load}>Try again</QuietButton>}
      </div>
    );
  }

  const { blocks } = draft.body;
  const current = selected ? findBlock(blocks, selected) : undefined;
  const setBlocks = (next: Block[]) => {
    setNotice(undefined);
    change((body) => ({ ...body, blocks: next }));
  };

  function add(place: "after" | "inside" | "end") {
    const block = newBlock();
    setBlocks(place === "end" || !current ? [...blocks, block] : insertBlock(blocks, block, place, current.id));
    setSelected(block.id);
  }

  function remove(block: Block) {
    setRemoved({ name: nameOf(block), body: draft!.body });
    setSelected(pathTo(blocks, block.id).at(-2)?.id ?? null);
    setBlocks(removeBlock(blocks, block.id));
  }

  async function openPreview() {
    setPreview(await adminFetch<Contact>("/contact").catch(() => ({})));
    scrollTo({ top: 0 });
  }

  async function makePublic() {
    setPublishing(true);
    setNotice(undefined);
    const done = await publish();
    setPublishing(false);
    if (done) setNotice("Published. Visitors see it now.");
  }

  async function previewFile(format: string) {
    setNotice(undefined);
    if (!(await save())) return;
    try {
      await downloadFile(`/resume/preview/${format}?language=${language}`);
    } catch (error) {
      setNotice(error instanceof AdminError && error.status === 401 ? "You've been signed out." : "The file couldn't be made. Try again.");
    }
  }

  const upToDate = state === "saved" && draft.version === draft.publishedVersion;
  const publicState = draft.publishedVersion === 0 ? "Not published yet" : upToDate ? "Visitors see this version" : "Visitors see an older version";

  return (
    <div>
      <div className="sticky top-0 z-20 -mx-5 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-gold/15 bg-ink/95 px-5 py-3 sm:-mx-8 sm:px-8">
        <p role="status" className="min-w-56 flex-1 text-sm">
          <span className={["refused", "outdated", "offline", "signed-out"].includes(state) ? "text-red-300" : ""}>{STATE_TEXT[state]}</span>
          <span className="text-ash"> · {publicState}</span>
        </p>
        <label hidden={!LANGUAGES_ON} className="flex items-center gap-2 text-sm">
          Words in
          <select
            value={language}
            onChange={(event) => isLanguage(event.target.value) && setLanguage(event.target.value)}
            className="border border-gold/35 bg-ink px-2 py-2 hover:border-gold"
          >
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {{ en: "English", hy: "Armenian", ru: "Russian" }[code]}
              </option>
            ))}
          </select>
        </label>
        {state === "outdated" && <QuietButton onClick={load}>Load the newer version</QuietButton>}
        {preview ? <QuietButton onClick={() => setPreview(undefined)}>Back to editing</QuietButton> : <QuietButton onClick={openPreview}>Preview page</QuietButton>}
        <PrimaryButton onClick={makePublic} disabled={publishing || upToDate || state === "outdated" || state === "signed-out"}>
          {publishing ? "Publishing…" : "Publish"}
        </PrimaryButton>
      </div>

      <div aria-live="polite" className="text-sm">
        {notice && <p className="pt-4 text-amber">{notice}</p>}
        {removed && (
          <p className="flex items-center gap-4 pt-4">
            Removed “{removed.name}”.
            <QuietButton
              onClick={() => {
                change(() => removed.body);
                setRemoved(undefined);
              }}
            >
              Undo
            </QuietButton>
          </p>
        )}
        {problems.length > 0 && (
          <div className="mt-4 border border-red-400/50 p-4">
            <p className="text-red-300">Fix this first:</p>
            <ul className="mt-2 space-y-1.5">
              {problems.map((problem, i) => {
                const block = problem.blockId ? findBlock(blocks, problem.blockId) : undefined;
                return (
                  <li key={i}>
                    <button
                      type="button"
                      className="text-left underline decoration-gold/50 underline-offset-4 hover:text-amber"
                      onClick={() => {
                        setPreview(undefined);
                        setSelected(problem.blockId);
                        setLanguage("en");
                      }}
                    >
                      {block ? nameOf(block) : "Top of the page"}
                    </button>
                    : {problem.message}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {preview ? (
        <div>
          {page === "resume" && (
            <div className="flex flex-wrap items-center gap-3 pt-5 text-sm">
              <span className="text-ash">Check the files:</span>
              <QuietButton onClick={() => previewFile("pdf")}>PDF</QuietButton>
              <QuietButton onClick={() => previewFile("docx")}>Word</QuietButton>
              <QuietButton onClick={() => previewFile("md")}>Markdown</QuietButton>
            </div>
          )}
          <div lang={language} className="mt-5 border border-gold/20">
            <TextProvider language={language}>
              {page === "resume" ? (
                <ResumeView preview page={{ body: draft.body, photos: draft.photos, contact: preview }} />
              ) : (
                <AboutView page={{ body: draft.body, photos: draft.photos, contact: preview }} />
              )}
            </TextProvider>
          </div>
        </div>
      ) : (
        <div className="grid gap-x-12 gap-y-8 pt-6 lg:grid-cols-[19rem_1fr]">
          <div className="lg:sticky lg:top-24 lg:max-h-[calc(100svh-8rem)] lg:self-start lg:overflow-y-auto">
            <Outline
              blocks={blocks}
              selected={current?.id ?? null}
              problems={problems}
              onSelect={setSelected}
              onMove={(id, place, target) => {
                const next = moveBlock(blocks, id, place, target);
                if (next) setBlocks(next);
                else setNotice("That block can't go there: blocks nest at most 5 deep, and never inside themselves.");
              }}
            />
            <div className="mt-4 space-y-2 px-2">
              <QuietButton onClick={() => add("end")}>Add a section</QuietButton>
              {blocks.length === 0 && (
                <div className="pt-2">
                  <QuietButton onClick={() => setBlocks(STARTERS[page].map((title) => newBlock(title)))}>
                    {page === "resume" ? "Start with the usual resume sections" : "Start with suggested sections"}
                  </QuietButton>
                </div>
              )}
            </div>
          </div>

          <div className="max-w-2xl pb-24">
            {current ? (
              <>
                <h2 className="text-2xl font-medium">{nameOf(current)}</h2>
                <div className="mt-4 mb-8 flex flex-wrap gap-2">
                  <QuietButton onClick={() => add("inside")} disabled={!canHaveChildren(blocks, current.id)}>
                    Add a block inside
                  </QuietButton>
                  <QuietButton onClick={() => add("after")}>Add a block after</QuietButton>
                  {STEPS.map(({ step, label }) => {
                    const next = stepBlock(blocks, current.id, step);
                    return (
                      <QuietButton key={step} disabled={!next} onClick={() => next && setBlocks(next)}>
                        {label}
                      </QuietButton>
                    );
                  })}
                  <QuietButton onClick={() => remove(current)} className="border-red-400/40 text-red-200 hover:border-red-300 hover:text-red-200">
                    Remove
                  </QuietButton>
                </div>
                <BlockForm
                  block={current}
                  language={language}
                  photos={draft.photos}
                  problems={problems}
                  onPhoto={addPhoto}
                  onChange={(update) => change((body) => ({ ...body, blocks: updateBlock(body.blocks, current.id, update) }))}
                />
              </>
            ) : (
              <>
                <h2 className="mb-8 text-2xl font-medium">Top of the page</h2>
                <HeaderForm
                  page={page}
                  body={draft.body}
                  language={language}
                  problems={problems}
                  onChange={(update) => change((body) => ({ ...body, header: { ...body.header, [language]: { ...body.header[language], ...update } } }))}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
