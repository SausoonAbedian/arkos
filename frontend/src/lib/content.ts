/** A page built from blocks, as the API sends it. Words are kept per language; "en" is the one everyone falls back to. */
export type BlockText = {
  title?: string | null;
  subtitle?: string | null;
  location?: string | null;
  body?: string | null;
  photoDescription?: string | null;
};

export type HeaderText = { title?: string | null; subtitle?: string | null; summary?: string | null };

export type Block = {
  id: string;
  text: Record<string, BlockText>;
  /** "2021" or "2021-03" */
  start?: string | null;
  end?: string | null;
  ongoing: boolean;
  link?: string | null;
  tags: string[];
  photoId?: string | null;
  blocks: Block[];
};

export type ContentBody = { header: Record<string, HeaderText>; blocks: Block[] };
export type PhotoSizes = Record<string, { width: number; height: number }>;
export type Contact = { email?: string | null; linkedIn?: string | null; gitHub?: string | null };
export type PublicPage = { body: ContentBody; photos: PhotoSizes; contact: Contact };
export type PageKey = "resume" | "about";

/** The words in a language, with English for whatever isn't translated yet. The downloads do the same. */
function inLanguage<T extends object>(texts: Record<string, T>, language: string): T {
  const own = Object.entries(texts[language] ?? {}).filter(([, value]) => typeof value === "string" && value.trim() !== "");
  return { ...texts.en, ...Object.fromEntries(own) } as T;
}

export const textOf = (block: Block, language: string): BlockText => inLanguage(block.text, language);
export const headerOf = (body: ContentBody, language: string): HeaderText => inLanguage(body.header, language);

export type TextPart = { kind: "paragraph"; text: string } | { kind: "list"; items: string[] };

/** An empty line starts a new paragraph, and lines starting with "- " make a list. The downloads follow the same rule. */
export function splitText(text: string | null | undefined): TextPart[] {
  const parts: TextPart[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0) parts.push({ kind: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (const line of (text ?? "").split(/\r?\n/).map((raw) => raw.trim())) {
    if (line.startsWith("- ")) {
      endParagraph();
      const last = parts.at(-1);
      if (last?.kind === "list") last.items.push(line.slice(2).trim());
      else parts.push({ kind: "list", items: [line.slice(2).trim()] });
    } else if (line === "") {
      endParagraph();
      // A gap also ends the list, so the next one starts fresh.
      if (parts.at(-1)?.kind === "list") parts.push({ kind: "paragraph", text: "" });
    } else {
      paragraph.push(line);
    }
  }
  endParagraph();
  return parts.filter((part) => part.kind === "list" || part.text !== "");
}

function formatDate(date: string | null | undefined, locale: string): string | undefined {
  if (!date) return undefined;
  return date.length === 7 ? new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}-01T00:00:00Z`)) : date;
}

export function formatDates({ start, end, ongoing }: Pick<Block, "start" | "end" | "ongoing">, present: string, locale: string): string | undefined {
  const from = formatDate(start, locale);
  const to = ongoing ? present : formatDate(end, locale);
  if (from === to) return from;
  return [from, to].filter(Boolean).join(" – ") || undefined;
}

/** Every tag used in these blocks, most used first. */
export function tagsIn(blocks: Block[]): string[] {
  const counts = new Map<string, number>();
  const visit = (block: Block) => {
    block.tags.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1));
    block.blocks.forEach(visit);
  };
  blocks.forEach(visit);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([tag]) => tag);
}

export const usesTag = (block: Block, tag: string): boolean => block.tags.includes(tag) || block.blocks.some((child) => usesTag(child, tag));

/** "https://www.example.com/a/" becomes "example.com/a" */
export const readableAddress = (address: string) => address.replace(/^(https?:\/\/(www\.)?|mailto:)/, "").replace(/\/$/, "");
