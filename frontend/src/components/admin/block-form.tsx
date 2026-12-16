"use client";

import { useId, useState, type ChangeEvent } from "react";
import { Photo } from "@/components/content/photo";
import { adminFetch, AdminError } from "@/lib/admin-api";
import type { Language } from "@/content/languages";
import type { Block, BlockText, ContentBody, HeaderText, PageKey, PhotoSizes } from "@/lib/content";
import { withText } from "./block-tree";
import { Field, fieldStyle, QuietButton, TextArea } from "./ui";
import type { Problem } from "./use-draft";

const TEXT_HINT = "Leave an empty line to start a new paragraph. Start a line with “- ” to make a list.";

type Errors = (field: string) => string | undefined;
const errorsFor = (problems: Problem[], blockId: string | null): Errors => {
  const own = problems.filter((problem) => problem.blockId === blockId);
  return (field) => own.find((problem) => problem.field === field)?.message;
};

const value = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => event.target.value;

/** Under a field being translated: what it says in English. */
const englishHint = (language: Language, english: string | null | undefined) => (language === "en" ? undefined : english?.trim() ? `English: ${english}` : "Empty in English.");

type HeaderFormProps = { page: PageKey; body: ContentBody; language: Language; problems: Problem[]; onChange: (change: HeaderText) => void };

export function HeaderForm({ page, body, language, problems, onChange }: HeaderFormProps) {
  const header = body.header[language] ?? {};
  const english = body.header.en ?? {};
  const hint = (field: keyof HeaderText) => englishHint(language, english[field]);
  const error = errorsFor(problems, null);
  const resume = page === "resume";
  return (
    <div className="space-y-6">
      <Field
        label={resume ? "Your name" : "Headline"}
        hint={hint("title") ?? (resume ? "Also used for the names of the downloaded files." : undefined)}
        value={header.title ?? ""}
        error={error("title")}
        onChange={(event) => onChange({ title: value(event) })}
      />
      <Field
        label={resume ? "What you do" : "Line under the headline"}
        hint={hint("subtitle")}
        placeholder={resume ? "Backend engineer" : undefined}
        value={header.subtitle ?? ""}
        error={error("subtitle")}
        onChange={(event) => onChange({ subtitle: value(event) })}
      />
      <TextArea
        label={resume ? "Short summary" : "Opening text"}
        hint={hint("summary") ?? TEXT_HINT}
        value={header.summary ?? ""}
        error={error("summary")}
        onChange={(event) => onChange({ summary: value(event) })}
      />
    </div>
  );
}

type BlockFormProps = {
  block: Block;
  language: Language;
  photos: PhotoSizes;
  problems: Problem[];
  onChange: (change: (block: Block) => Block) => void;
  onPhoto: (id: string, width: number, height: number) => void;
};

export function BlockForm({ block, language, photos, problems, onChange, onPhoto }: BlockFormProps) {
  const text = block.text[language] ?? {};
  const error = errorsFor(problems, block.id);
  const setText = (change: Partial<BlockText>) => onChange((current) => withText(current, change, language));
  const set = (change: Partial<Block>) => onChange((current) => ({ ...current, ...change }));
  if (language !== "en") return <TranslationForm block={block} language={language} error={error} onChange={setText} />;
  return (
    <div className="space-y-6">
      <Field label="Title" value={text.title ?? ""} error={error("title")} onChange={(event) => setText({ title: value(event) })} />
      <div className="grid gap-6 sm:grid-cols-2">
        <Field
          label="Second line"
          placeholder="Role, degree or type"
          value={text.subtitle ?? ""}
          error={error("subtitle")}
          onChange={(event) => setText({ subtitle: value(event) })}
        />
        <Field
          label="Place"
          placeholder="City, country or Remote"
          value={text.location ?? ""}
          error={error("location")}
          onChange={(event) => setText({ location: value(event) })}
        />
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <DateField label="From" date={block.start} error={error("start")} onChange={(start) => set({ start })} />
        <div>
          <DateField label="To" date={block.end} disabled={block.ongoing} error={error("end")} onChange={(end) => set({ end })} />
          <label className="mt-2.5 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={block.ongoing}
              onChange={(event) => set({ ongoing: event.target.checked, ...(event.target.checked && { end: null }) })}
              className="size-4 accent-amber"
            />
            Still going on
          </label>
        </div>
      </div>
      <TextArea label="Text" hint={TEXT_HINT} value={text.body ?? ""} error={error("body")} onChange={(event) => setText({ body: value(event) })} />
      <Field
        label="Link"
        type="url"
        placeholder="https://"
        value={block.link ?? ""}
        error={error("link")}
        onChange={(event) => set({ link: value(event).trim() || null })}
      />
      {/* Starts afresh for each block, so half-typed tags never move to another one. */}
      <TagsField key={`tags-${block.id}`} tags={block.tags} error={error("tags")} onChange={(tags) => set({ tags })} />
      <PhotoField
        key={`photo-${block.id}`}
        block={block}
        photos={photos}
        error={error("photoDescription")}
        onDescribe={(photoDescription) => setText({ photoDescription })}
        onChange={(photoId) => set({ photoId })}
        onPhoto={onPhoto}
      />
    </div>
  );
}

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1).padStart(2, "0"),
  name: new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, i, 1))),
}));

const TRANSLATED: { field: keyof BlockText; label: string; long?: boolean }[] = [
  { field: "title", label: "Title" },
  { field: "subtitle", label: "Second line" },
  { field: "location", label: "Place" },
  { field: "body", label: "Text", long: true },
  { field: "photoDescription", label: "What the photo shows" },
];

type TranslationFormProps = { block: Block; language: Language; error: Errors; onChange: (change: Partial<BlockText>) => void };

/** Only the words, and only where there is something to translate. Dates, links and photos are the same in every language. */
function TranslationForm({ block, language, error, onChange }: TranslationFormProps) {
  const text = block.text[language] ?? {};
  const english = block.text.en ?? {};
  const fields = TRANSLATED.filter(({ field }) => english[field]?.trim() || text[field]?.trim());
  if (fields.length === 0) return <p className="text-ash">This block has no words in English yet, so there&apos;s nothing to translate.</p>;
  return (
    <div className="space-y-6">
      {fields.map(({ field, label, long }) => {
        const Input = long ? TextArea : Field;
        return (
          <Input
            key={field}
            label={label}
            lang={language}
            hint={englishHint(language, english[field])}
            value={text[field] ?? ""}
            error={error(field)}
            onChange={(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ [field]: value(event) })}
          />
        );
      })}
    </div>
  );
}

function DateField({ label, date, disabled, error, onChange }: { label: string; date?: string | null; disabled?: boolean; error?: string; onChange: (date: string | null) => void }) {
  const [typed, setTyped] = useState<{ from: string | null | undefined; year: string }>();
  const month = date?.slice(5) ?? "";
  // A year that is still being typed isn't a date yet, so it stays here until it has four digits.
  const year = typed && typed.from === date ? typed.year : (date?.slice(0, 4) ?? "");
  return (
    <fieldset disabled={disabled} className="disabled:opacity-40">
      <legend className="mb-1.5 text-sm text-ivory/85">{label}</legend>
      <div className="flex gap-2">
        <select
          aria-label={`${label}: month`}
          value={month}
          disabled={!date}
          onChange={(event) => onChange(event.target.value ? `${date!.slice(0, 4)}-${event.target.value}` : date!.slice(0, 4))}
          className={`${fieldStyle} flex-1 disabled:opacity-50`}
        >
          <option value="">Month (optional)</option>
          {MONTHS.map(({ value: number, name }) => (
            <option key={number} value={number}>
              {name}
            </option>
          ))}
        </select>
        <input
          aria-label={`${label}: year`}
          inputMode="numeric"
          maxLength={4}
          placeholder="Year"
          value={year}
          aria-invalid={error ? true : undefined}
          onChange={(event) => {
            const next = value(event).replace(/\D/g, "");
            if (next.length === 4) {
              setTyped(undefined);
              onChange(month ? `${next}-${month}` : next);
            } else if (next === "") {
              setTyped(undefined);
              onChange(null);
            } else {
              setTyped({ from: date, year: next });
            }
          }}
          className={`${fieldStyle} w-24!`}
        />
      </div>
      {error && <p className="mt-1.5 text-sm text-red-300">{error}</p>}
    </fieldset>
  );
}

const parseTags = (typed: string) => [...new Set(typed.split(",").map((tag) => tag.trim()).filter(Boolean))];

function TagsField({ tags, error, onChange }: { tags: string[]; error?: string; onChange: (tags: string[]) => void }) {
  const [typed, setTyped] = useState(tags.join(", "));
  return (
    <Field
      label="Skills or tags"
      hint="Separate them with commas. On the resume, visitors can filter your work by them."
      value={typed}
      error={error}
      onChange={(event) => {
        setTyped(value(event));
        onChange(parseTags(value(event)));
      }}
      onBlur={() => setTyped(parseTags(typed).join(", "))}
    />
  );
}

const UPLOAD_ERRORS: Record<number, string> = {
  0: "The server isn't answering. Try again in a moment.",
  401: "You've been signed out. Sign in again in another tab, then retry.",
  413: "That photo is over 10 MB. Choose a smaller one.",
  415: "That file can't be used. Choose a JPEG, PNG or WebP photo.",
};

type PhotoFieldProps = {
  block: Block;
  photos: PhotoSizes;
  error?: string;
  onDescribe: (description: string) => void;
  onChange: (photoId: string | null) => void;
  onPhoto: (id: string, width: number, height: number) => void;
};

function PhotoField({ block, photos, error, onDescribe, onChange, onPhoto }: PhotoFieldProps) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // So choosing the same file again counts as a change.
    event.target.value = "";
    if (!file) return;
    setFailure(undefined);
    if (file.size > 10 * 1024 * 1024) return setFailure(UPLOAD_ERRORS[413]);
    setBusy(true);
    try {
      const photo = await adminFetch<{ id: string; width: number; height: number }>("/photos", { body: file });
      onPhoto(photo.id, photo.width, photo.height);
      onChange(photo.id);
    } catch (reason) {
      setFailure(UPLOAD_ERRORS[reason instanceof AdminError ? reason.status : 0] ?? UPLOAD_ERRORS[0]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="mb-1.5 text-sm text-ivory/85">Photo</p>
      <Photo block={block} photos={photos} sizes="20rem" className="mb-3 h-auto max-h-60 w-auto max-w-full" />
      <div className="flex flex-wrap items-center gap-3">
        <input id={id} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} disabled={busy} className="peer sr-only" />
        <label
          htmlFor={id}
          className="cursor-pointer border border-gold/35 px-3 py-2 text-sm transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-amber hover:border-gold hover:text-amber"
        >
          {busy ? "Uploading…" : block.photoId ? "Replace photo" : "Add a photo"}
        </label>
        {block.photoId && <QuietButton onClick={() => onChange(null)}>Remove photo</QuietButton>}
      </div>
      <p role="alert" className="mt-2 text-sm text-red-300 empty:hidden">
        {failure}
      </p>
      {block.photoId ? (
        <div className="mt-4">
          <Field
            label="What the photo shows"
            hint="Read aloud to visitors who can't see it."
            value={block.text.en?.photoDescription ?? ""}
            error={error}
            onChange={(event) => onDescribe(value(event))}
          />
        </div>
      ) : (
        <p className="mt-2 text-sm text-ash">Optional. JPEG, PNG or WebP, up to 10 MB. Photos show on the site, not in the downloads.</p>
      )}
    </div>
  );
}
