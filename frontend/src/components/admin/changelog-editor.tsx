"use client";

import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { useState } from "react";
import { ChangelogView, KIND_ICONS } from "@/components/content/changelog-view";
import { DRAFTED_NOTES, type DraftedNote } from "@/content/changelog-drafts";
import { en } from "@/content/en";
import { showChanges } from "@/lib/admin-api";
import { formatDay, inOrder, isDay, KINDS, versionOf } from "@/lib/changelog";
import { textOf, type Block, type ContentBody } from "@/lib/content";
import { newBlock, removeBlock, restoreBlock, stepBlock, updateBlock, withText } from "./block-tree";
import { LoadingDraft, SaveBar } from "./save-bar";
import { Field, IconButton, QuietButton, TextArea } from "./ui";
import { useDraft, type Problem } from "./use-draft";

const nameOf = (version: Block) => textOf(version).title?.trim() || "New version";

/** A drafted note as a version to correct. */
const fromDraft = ({ number, date, summary, changes }: DraftedNote): Block => ({
  ...newBlock(number, changes.map(([kind, title, body]) => ({ ...withText(newBlock(title), { body }), kind }))),
  text: { en: { title: number, subtitle: summary } },
  start: date,
});

/**
 * The changelog: a list of versions, and the form of the one that is open. A version without a date is still being
 * written and stays off the site, whatever is published.
 */
export function ChangelogEditor() {
  const { draft, state, problems, change, publish, load } = useDraft("changelog");
  const [selected, setSelected] = useState<string>();
  const [preview, setPreview] = useState(false);
  /** What was just taken out, and how to bring it back into the page as it is by then. */
  const [removed, setRemoved] = useState<{ text: string; undo: (now: ContentBody) => ContentBody }>();
  const [notice, setNotice] = useState<string>();
  const [publishing, setPublishing] = useState(false);

  if (!draft) return <LoadingDraft state={state} onLoad={load} />;

  const versions = inOrder(draft.body.blocks);
  // A drafted note is offered until the list has a version with its number.
  const drafted = DRAFTED_NOTES.filter(({ number }) => !versions.some((version) => textOf(version).title?.trim() === number));
  const current = versions.find(({ id }) => id === selected) ?? versions[0];
  const ownerOf = (blockId: string | null) => versions.find((version) => version.id === blockId || version.blocks.some(({ id }) => id === blockId));
  const broken = new Set(problems.map(({ blockId }) => ownerOf(blockId)?.id));

  const setBlocks = (update: (blocks: Block[]) => Block[]) => {
    setNotice(undefined);
    change((body) => ({ ...body, blocks: update(body.blocks) }));
  };
  const update = (id: string, next: (block: Block) => Block) => setBlocks((blocks) => updateBlock(blocks, id, next));

  function addVersion(version = newBlock()) {
    setBlocks((blocks) => [version, ...blocks]);
    setSelected(version.id);
    setPreview(false);
  }

  function remove(block: Block, text: string) {
    const before = draft!.body.blocks;
    setRemoved({ text, undo: (now) => ({ ...now, blocks: restoreBlock(now.blocks, before, block.id) }) });
    setBlocks((blocks) => removeBlock(blocks, block.id));
  }

  /** What was taken out here belongs to the version that is given up. */
  const loadNewer = () => {
    setRemoved(undefined);
    void load();
  };

  async function makePublic() {
    setPublishing(true);
    setNotice(undefined);
    if (await publish()) setNotice(`Published. ${await showChanges()}`);
    // What to fix is shown at the fields.
    else setPreview(false);
    setPublishing(false);
  }

  return (
    <div>
      <SaveBar draft={draft} state={state} publishing={publishing} onLoad={loadNewer} onPublish={makePublic}>
        <QuietButton
          disabled={versions.length === 0}
          onClick={() => {
            setPreview(!preview);
            scrollTo({ top: 0 });
          }}
        >
          {preview ? "Back to editing" : "Preview page"}
        </QuietButton>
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
                const owner = ownerOf(problem.blockId);
                return (
                  <li key={i}>
                    <button
                      type="button"
                      className="text-left underline decoration-gold/50 underline-offset-4 hover:text-amber"
                      onClick={() => {
                        setPreview(false);
                        setSelected(owner?.id);
                      }}
                    >
                      {owner ? nameOf(owner) : "The changelog"}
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
        <div className="mt-5 mb-24 border border-gold/20">
          <ChangelogView preview log={{ versions: versions.map(versionOf), page: 1, pages: 1 }} />
        </div>
      ) : (
        <div className="grid gap-x-8 gap-y-8 pt-6 lg:grid-cols-[17rem_1fr] xl:grid-cols-[19rem_1fr] xl:gap-x-12">
          <div className="lg:sticky lg:top-24 lg:max-h-[calc(100svh-8rem)] lg:self-start lg:overflow-y-auto">
            <div className="flex flex-col items-start gap-2 px-2 pb-3">
              <QuietButton onClick={() => addVersion()}>Add a version</QuietButton>
              {drafted.map((note) => (
                <QuietButton key={note.number} onClick={() => addVersion(fromDraft(note))}>
                  Add the drafted note for {note.number}
                </QuietButton>
              ))}
            </div>
            {/* In a narrow window the form stands under the list, so a long list scrolls by itself. */}
            <nav aria-label="Versions" className="max-lg:max-h-72 max-lg:overflow-y-auto">
              <ul>
                {versions.map((version) => (
                  <li key={version.id}>
                    <button
                      type="button"
                      aria-current={version.id === current?.id}
                      onClick={() => setSelected(version.id)}
                      className={`block w-full px-2 py-2 text-left transition-colors hover:text-amber ${version.id === current?.id ? "bg-gold/15 text-amber" : ""}`}
                    >
                      <span className="block truncate font-display font-medium">
                        {broken.has(version.id) && <span className="mr-1.5 font-sans text-sm font-normal text-red-300">Fix:</span>}
                        {nameOf(version)}
                      </span>
                      <span className={`block text-sm ${isDay(version.start) ? "text-ash" : "text-amber/80"}`}>
                        {isDay(version.start) ? formatDay(version.start) : "No date: not on the site"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            {drafted.length > 0 && <p className="px-2 pt-3 text-sm text-ash">A drafted note is a first version of the text. Correct it, then publish.</p>}
            {versions.length === 0 && <p className="px-2 pt-3 text-sm text-ash">No versions yet. Until one with a date is published, the site shows no changelog at all.</p>}
          </div>

          {current && (
            <div className="max-w-2xl pb-24">
              <VersionForm
                key={current.id}
                version={current}
                problems={problems}
                onChange={(next) => update(current.id, next)}
                onChangeIn={update}
                onMove={(id, step) => setBlocks((blocks) => stepBlock(blocks, id, step) ?? blocks)}
                onRemoveChange={(block) => remove(block, `Removed the change “${textOf(block).title?.trim() || "without a title"}”.`)}
              />
              <div className="mt-12 border-t border-gold/15 pt-6">
                <QuietButton
                  onClick={() => {
                    remove(current, `Removed version ${nameOf(current)}.`);
                    setSelected(undefined);
                  }}
                  className="border-red-400/40 text-red-200 hover:border-red-300 hover:text-red-200"
                >
                  Remove this version
                </QuietButton>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type VersionFormProps = {
  version: Block;
  problems: Problem[];
  onChange: (change: (version: Block) => Block) => void;
  onChangeIn: (id: string, change: (block: Block) => Block) => void;
  onMove: (id: string, step: "up" | "down") => void;
  onRemoveChange: (block: Block) => void;
};

function VersionForm({ version, problems, onChange, onChangeIn, onMove, onRemoveChange }: VersionFormProps) {
  const text = textOf(version);
  const errorOf = (id: string, field: string) => problems.find((problem) => problem.blockId === id && problem.field === field)?.message;
  return (
    <div className="@container space-y-6">
      <h2 className="text-2xl font-medium">{text.title?.trim() ? `Version ${text.title.trim()}` : "New version"}</h2>
      <div className="grid gap-6 @xl:grid-cols-2">
        <Field
          label="Version number"
          placeholder="1.2.0"
          inputMode="decimal"
          value={text.title ?? ""}
          error={errorOf(version.id, "title")}
          onChange={(event) => onChange((current) => withText(current, { title: event.target.value }))}
        />
        <Field
          label="Date it went live"
          type="date"
          hint={isDay(version.start) ? "Shown on the site once you publish." : "Without a date, this version stays off the site."}
          value={version.start ?? ""}
          error={errorOf(version.id, "start")}
          onChange={(event) => onChange((current) => ({ ...current, start: event.target.value || null }))}
          style={{ colorScheme: "dark" }}
        />
      </div>
      <Field
        label="One sentence about it"
        placeholder="A small fix on the resume."
        value={text.subtitle ?? ""}
        error={errorOf(version.id, "subtitle")}
        onChange={(event) => onChange((current) => withText(current, { subtitle: event.target.value }))}
      />

      <div>
        <h3 className="font-display text-xl font-medium">Changes</h3>
        <p className="mt-1 text-sm text-ash">The homepage shows the first four of the newest version. The page shows all of them.</p>
        <ol className="mt-4 space-y-4">
          {version.blocks.map((change, i) => (
            <li key={change.id} className="border border-gold/20 p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div role="group" aria-label="Kind of change" className="flex">
                  {KINDS.map((kind) => {
                    const Icon = KIND_ICONS[kind];
                    return (
                      <button
                        key={kind}
                        type="button"
                        aria-pressed={change.kind === kind}
                        onClick={() => onChangeIn(change.id, (current) => ({ ...current, kind }))}
                        className="-ml-px flex items-center gap-2 border border-gold/35 px-3 py-2 text-sm outline-offset-2 transition-colors first:ml-0 hover:text-amber aria-pressed:relative aria-pressed:border-amber aria-pressed:bg-amber aria-pressed:text-ink"
                      >
                        <Icon aria-hidden size={16} strokeWidth={1.75} />
                        {en.changelog.kinds[kind]}
                      </button>
                    );
                  })}
                </div>
                <div className="ml-auto flex">
                  <IconButton icon={ChevronUp} label="Move up" disabled={i === 0} onClick={() => onMove(change.id, "up")} />
                  <IconButton icon={ChevronDown} label="Move down" disabled={i === version.blocks.length - 1} onClick={() => onMove(change.id, "down")} />
                  <IconButton icon={Trash2} label="Remove this change" onClick={() => onRemoveChange(change)} />
                </div>
              </div>
              {errorOf(change.id, "kind") && <p className="mt-2 text-sm text-red-300">{errorOf(change.id, "kind")}</p>}
              <div className="mt-4 space-y-4">
                <Field
                  label="What it is about"
                  placeholder="Resume"
                  value={textOf(change).title ?? ""}
                  error={errorOf(change.id, "title")}
                  onChange={(event) => onChangeIn(change.id, (current) => withText(current, { title: event.target.value }))}
                />
                <TextArea
                  label="What changed"
                  rows={2}
                  className="min-h-20"
                  value={textOf(change).body ?? ""}
                  error={errorOf(change.id, "body")}
                  onChange={(event) => onChangeIn(change.id, (current) => withText(current, { body: event.target.value }))}
                />
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-4">
          <QuietButton onClick={() => onChange((current) => ({ ...current, blocks: [...current.blocks, { ...newBlock(), kind: "new" }] }))}>Add a change</QuietButton>
        </div>
      </div>
    </div>
  );
}
