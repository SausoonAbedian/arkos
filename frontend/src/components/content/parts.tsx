import { en } from "@/content/en";
import { formatDates, readableAddress, splitText, type ResumeEntry } from "@/lib/content";

/** A text of one paragraph, or lines that make paragraphs and lists. */
export function Prose({ text, className = "" }: { text: string | readonly string[]; className?: string }) {
  const parts = splitText(typeof text === "string" ? [text] : text);
  if (parts.length === 0) return null;
  return (
    <div className={`space-y-3 leading-relaxed ${className}`}>
      {parts.map((part, i) =>
        part.kind === "paragraph" ? (
          <p key={i}>{part.text}</p>
        ) : (
          <ul key={i} className="space-y-1.5">
            {part.items.map((item, j) => (
              <li key={j} className="relative pl-5 before:absolute before:top-[0.6em] before:left-0.5 before:size-1.5 before:rotate-45 before:bg-gold">
                {item}
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

export function EntryDetails({ entry, className = "" }: { entry: ResumeEntry; className?: string }) {
  const parts = [formatDates(entry, en.resume.present), entry.place].filter(Boolean);
  return parts.length > 0 ? <p className={className}>{parts.join(" · ")}</p> : null;
}

export function EntryLink({ entry }: { entry: ResumeEntry }) {
  if (!entry.link) return null;
  return (
    <a href={entry.link} rel="noopener" className="inline-block break-all text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
      {readableAddress(entry.link)}
    </a>
  );
}

export function Tags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ash">
      {tags.map((tag) => (
        <li key={tag}>{tag}</li>
      ))}
    </ul>
  );
}
