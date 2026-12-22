"use client";

import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import { ResumeView } from "@/components/content/resume-view";
import { AdminError, downloadFile, showChanges } from "@/lib/admin-api";
import type { Block, ContentBody } from "@/lib/content";
import { BlockForm, HeaderForm } from "./block-form";
import { canHaveChildren, findBlock, insertBlock, moveBlock, newBlock, pathTo, removeBlock, restoreBlock, stepBlock, updateBlock, type Step } from "./block-tree";
import { nameOf, Outline } from "./outline";
import { ResumeUpload } from "./resume-upload";
import { LoadingDraft, SaveBar } from "./save-bar";
import { QuietButton } from "./ui";
import { useDraft } from "./use-draft";

const STARTERS = ["Experience", "Education", "Projects", "Skills", "Languages"];

const STEPS: { step: Step; label: string }[] = [
  { step: "up", label: "Move up" },
  { step: "down", label: "Move down" },
  { step: "in", label: "Put inside the block above" },
  { step: "out", label: "Take out one level" },
];

/** The resume, built from blocks. */
export function ResumeEditor() {
  const { draft, state, problems, change, save, publish, load, addPhoto } = useDraft("resume");
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  /** Only matters in a window under 1024 px, where the list is folded away above the form. Picking a block folds it again. */
  const [listOpen, setListOpen] = useState(false);
  const picker = useRef<HTMLButtonElement>(null);
  /** What was just taken out, and how to bring it back into the page as it is by then. */
  const [removed, setRemoved] = useState<{ text: string; undo: (now: ContentBody) => ContentBody }>();
  const [uploadNotes, setUploadNotes] = useState<string[]>([]);
  const [notice, setNotice] = useState<string>();
  const [publishing, setPublishing] = useState(false);

  if (!draft) return <LoadingDraft state={state} onLoad={load} />;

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
    setListOpen(false);
  }

  function remove(block: Block) {
    setRemoved({ text: `Removed “${nameOf(block)}”.`, undo: (now) => ({ ...now, blocks: restoreBlock(now.blocks, blocks, block.id) }) });
    setSelected(pathTo(blocks, block.id).at(-2)?.id ?? null);
    setBlocks(removeBlock(blocks, block.id));
  }

  /** What was taken out here belongs to the version that is given up. */
  const loadNewer = () => {
    setRemoved(undefined);
    void load();
  };

  function openPreview() {
    setPreview(true);
    scrollTo({ top: 0 });
  }

  async function makePublic() {
    setPublishing(true);
    setNotice(undefined);
    setUploadNotes([]);
    const done = await publish();
    if (done) setNotice(`Published. ${await showChanges()}`);
    setPublishing(false);
  }

  async function previewFile(format: string) {
    setNotice(undefined);
    if (!(await save())) return;
    try {
      await downloadFile(`/resume/preview/${format}`);
    } catch (error) {
      setNotice(error instanceof AdminError && error.status === 401 ? "You've been signed out." : "The file couldn't be made. Try again.");
    }
  }

  return (
    <div>
      <SaveBar draft={draft} state={state} publishing={publishing} onLoad={loadNewer} onPublish={makePublic}>
        {preview ? <QuietButton onClick={() => setPreview(false)}>Back to editing</QuietButton> : <QuietButton onClick={openPreview}>Preview page</QuietButton>}
      </SaveBar>

      <div aria-live="polite" className="text-sm">
        {notice && <p className="pt-4 text-amber">{notice}</p>}
        {removed && (
          <p className="flex items-center gap-4 pt-4">
            {removed.text}
            <QuietButton
              onClick={() => {
                change(removed.undo);
                setRemoved(undefined);
                setUploadNotes([]);
              }}
            >
              Undo
            </QuietButton>
          </p>
        )}
        {uploadNotes.length > 0 && (
          <ul className="max-w-3xl list-disc space-y-1 pt-4 pl-5 text-ash">
            {uploadNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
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
                        setPreview(false);
                        setSelected(problem.blockId);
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
          <div className="flex flex-wrap items-center gap-3 pt-5 text-sm">
            <span className="text-ash">Check the files:</span>
            <QuietButton onClick={() => previewFile("designed")}>Designed PDF</QuietButton>
            <QuietButton onClick={() => previewFile("pdf")}>Plain PDF</QuietButton>
          </div>
          <div className="mt-5 border border-gold/20">
            <ResumeView preview page={{ body: draft.body, photos: draft.photos }} />
          </div>
        </div>
      ) : (
        <div className="grid gap-x-8 gap-y-8 pt-6 lg:grid-cols-[17rem_1fr] xl:grid-cols-[19rem_1fr] xl:gap-x-12">
          <button
            ref={picker}
            type="button"
            aria-expanded={listOpen}
            aria-controls="resume-blocks"
            onClick={() => setListOpen(!listOpen)}
            className="group flex h-12 w-full scroll-mt-32 items-center justify-between gap-3 border border-gold/35 px-3.5 text-left text-amber transition-colors hover:border-gold aria-expanded:border-gold lg:hidden"
          >
            <span className="truncate">
              <span className="sr-only">Blocks: </span>
              {current ? nameOf(current) : "Top of the page"}
            </span>
            <ChevronDown aria-hidden size={18} strokeWidth={1.75} className="shrink-0 transition-transform group-aria-expanded:rotate-180" />
          </button>
          {/* An empty resume starts with what is in here, so then it is always open. */}
          <div id="resume-blocks" className={`${listOpen || blocks.length === 0 ? "" : "max-lg:hidden"} lg:sticky lg:top-24 lg:max-h-[calc(100svh-8rem)] lg:self-start lg:overflow-y-auto`}>
            <Outline
              blocks={blocks}
              selected={current?.id ?? null}
              problems={problems}
              onSelect={(id) => {
                setSelected(id);
                if (!listOpen) return;
                setListOpen(false);
                // The list can be longer than the window, so its form would otherwise open somewhere above.
                requestAnimationFrame(() => picker.current?.scrollIntoView({ behavior: "instant", block: "start" }));
              }}
              onMove={(id, place, target) => {
                const next = moveBlock(blocks, id, place, target);
                if (next) setBlocks(next);
                else setNotice("That block can't go there: blocks nest at most 5 deep, and never inside themselves.");
              }}
            />
            <div className="mt-4 space-y-2 px-2">
              <QuietButton onClick={() => add("end")}>Add a section</QuietButton>
              <ResumeUpload
                replaces={blocks.length > 0 || Object.values(draft.body.header.en ?? {}).some(Boolean)}
                onRead={({ body, notes, file }) => {
                  const before = draft.body;
                  setRemoved({ text: `The draft now has what's in “${file}”. Check it, then publish.`, undo: () => before });
                  setUploadNotes(notes);
                  setSelected(null);
                  setNotice(undefined);
                  // Without a name in the file, the one that was there stays.
                  change(() => ({ ...body, header: { en: { ...(!body.header.en.title && { title: before.header.en?.title }), ...body.header.en } } }));
                  openPreview();
                }}
              />
              {blocks.length === 0 && (
                <div className="pt-2">
                  <QuietButton onClick={() => setBlocks(STARTERS.map((title) => newBlock(title)))}>
                    Start with the usual resume sections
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
                  body={draft.body}
                  problems={problems}
                  onChange={(update) => change((body) => ({ ...body, header: { ...body.header, en: { ...body.header.en, ...update } } }))}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
