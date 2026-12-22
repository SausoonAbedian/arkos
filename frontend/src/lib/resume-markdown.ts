import { readableAddress, type Block, type BlockText, type ContentBody, type HeaderText } from "./content";
import { newId } from "./new-id";

/**
 * Turns a resume written in Markdown into the blocks of the resume page. People write resumes in many ways, so this
 * recognizes the common ones and keeps everything else as plain text. What can't be kept is named in `notes`.
 */
export type ReadResume = { body: ContentBody; notes: string[] };

const LONGEST_LINE = 200;
const LONGEST_TAG = 60;
const MOST_TAGS = 40;
/** Sections, entries and what is inside those. The editor allows 5. */
const DEEPEST = 5;

type Line = { kind: "text" | "bullet" | "blank"; raw: string; hard?: boolean };
type Part = { heading: string; level: number; lines: Line[]; parts: Part[] };
type Dates = Pick<Block, "start" | "end" | "ongoing">;

// ---- Words that mean something

const SECTION =
  /^(?:(?:professional|work|relevant|technical|key|core|other|selected|personal)\s+)*(?:experience|employment(?: history)?|work history|career(?: history)?|education|skills|projects|certifi\w+|licenses|awards|honou?rs|publications|languages|summary|profile|about(?: me)?|objective|interests|hobbies|references|volunteer\w*(?: experience| work)?|courses|training|contacts?(?: info\w*| details)?|achievements|accomplishments|technologies|tools|open source)(?:\s*(?:&|and|,|\/)\s*[\w ]+)?$/i;
const SUMMARY = /^(?:(?:professional|career|executive)\s+)?(?:summary|profile|about(?: me)?|objective|overview)$/i;
const CONTACT_SECTION = /^contacts?(?: info\w*| details| me)?$/i;
const SKILLS = /\b(?:skills?|technolog\w+|tools|tech stack|competenc\w+|expertise)\b/i;
const TAGS_LABEL = /^(?:(?:key|main)\s+)?(?:technolog(?:y|ies)(?: used)?|tech(?: stack)?|stack|tools(?: used)?|skills(?: used)?|built with|tags)$/i;
const DOCUMENT = /^(?:resume|résumé|cv|curriculum vitae)$/i;
const COMPANY_ENDING = /^(?:inc|llc|ltd|limited|gmbh|co|corp|cjsc|llp|plc|s\.?a|b\.?v)\b/i;

const DEGREE = /^(?:[BM]\.?\s?(?:S|A|Sc|Eng|Ed|Tech|BA|Com)\.?|Ph\.?\s?D\.?|bachelor|master|diploma)$/i;

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?:\+|\b00|\()\d[\d\s().-]{6,}\d|\b\d{3}[\s.-]\d{3}[\s.-]\d{3,4}\b/;
const PROFILE = /(?:linkedin|github|gitlab|t)\.(?:com|me)\/|^(?:linkedin|github|gitlab|portfolio|website|e-?mail|phone|telegram)\b/i;
const CONTACT_LABEL = /^(?:location|address|city|based in|phone|mobile|tel|e-?mail|website|linkedin|github|telegram)\s*:/i;
const ADDRESS = /^(?:https?:\/\/|www\.)\S+$/i;

// ---- Dates

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const YEAR = "(?:19|20)\\d{2}";
const DATE = `(?:${YEAR}[-/.](?:0[1-9]|1[0-2])(?!\\d)|(?:0?[1-9]|1[0-2])\\s?[/.]\\s?${YEAR}|(?:(?:\\d{1,2}\\s+)?${MONTH},?\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?)?${YEAR})`;
const UNTIL = "\\s*(?:[-–—−]|\\bto\\b|\\buntil\\b)\\s*";
const NOW = "(?:present|current(?:ly)?|now|today|ongoing)";
const RANGE = new RegExp(`(?<![\\w/.])(?:(${DATE})${UNTIL}(${DATE}|${NOW})|(${MONTH})${UNTIL}(${MONTH}\\s+${YEAR})|since\\s+(${DATE}))(?![\\w/])`, "i");
const SINGLE = new RegExp(`^(?:(?:graduated|graduation|completed|expected|class of|issued)(?: in)?:?\\s+)?(${DATE})$`, "i");
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "March 2021", "03/2021" and "2021-03" all become "2021-03". */
function toDate(text: string): string {
  const year = text.match(new RegExp(YEAR))![0];
  const rest = text.replace(year, " ").toLowerCase();
  const words = rest.split(/[^a-z]+/);
  const named = MONTHS.findIndex((month) => words.some((word) => word.startsWith(month)));
  const month = named >= 0 ? named + 1 : Number(rest.match(/\d{1,2}/)?.[0] ?? 0);
  return month >= 1 && month <= 12 ? `${year}-${String(month).padStart(2, "0")}` : year;
}

function findRange(text: string): { dates: Dates; before: string; after: string } | undefined {
  const match = RANGE.exec(text);
  if (!match) return undefined;
  const [whole, from, to, fromMonth, toMonth, since] = match;
  const end = to ?? toMonth;
  const ongoing = since !== undefined || new RegExp(`^${NOW}$`, "i").test(end);
  const last = ongoing ? null : toDate(end);
  const start = toDate(since ?? from ?? `${fromMonth} ${last!.slice(0, 4)}`);
  // A range that runs backwards isn't a period of time, so it stays as text.
  if (last && last.slice(0, start.length) < start.slice(0, last.length)) return undefined;
  return { dates: { start, end: last, ongoing }, before: text.slice(0, match.index), after: text.slice(match.index + whole.length) };
}

/** Splits "Engineer | Acme | 2020 – Present" into what comes before and after the dates. */
function readDetails(text: string): { dates?: Dates; before: string[]; after: string[] } {
  const range = findRange(text);
  if (range) return { dates: range.dates, before: pieces(range.before), after: pieces(range.after) };
  if (RANGE.test(text)) return { before: [text], after: [] };
  // A lone year only counts when it stands by itself, so "ICPC 2019" keeps its year.
  const all = pieces(text.replace(new RegExp(`\\s*\\((${DATE})\\)`, "i"), " | $1 | ").replace(new RegExp(`,\\s+(${DATE})$`, "i"), " | $1"));
  const at = all.findIndex((piece) => SINGLE.test(piece));
  if (at < 0) return { before: all, after: [] };
  return { dates: { start: toDate(all[at].match(SINGLE)![1]), end: null, ongoing: false }, before: all.slice(0, at), after: all.slice(at + 1) };
}

const pieces = (text: string) =>
  text
    .split(/\s*\|\s*|\s+[·•∙—–]\s+|\s+-\s+|\s+\/\/\s+|\t+| {3,}/)
    .map((piece) => piece.replace(/^[\s,;:()[\]·•|—–-]+(?=\S)|[\s,;:([·•|—–-]+$/g, "").replace(/^([^(]*)\)$/, "$1").trim())
    .filter(Boolean);

// ---- Formatting inside a line

type Link = { text: string; address: string };

/** The words without their formatting. `onLink` decides what stays of a link. */
function plain(raw: string, onLink: (link: Link) => string = ({ text }) => text): string {
  // Characters that were escaped are set aside, so they aren't taken for formatting.
  const kept: string[] = [];
  const keep = (text: string) => `${kept.push(text) - 1}`;
  return raw
    .replace(/\\([!-/:-@[-`{-~])/g, (_, character: string) => keep(character))
    .replace(/`+([^`]+)`+/g, (_, code: string) => keep(code))
    .replace(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/gi, (_, address: string) => keep(onLink({ text: address.replace(/^mailto:/, ""), address })))
    .replace(/<([^\s<>]+@[^\s<>]+)>/g, "$1")
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?((?:[^\s()<>]|\([^\s()]*\))*)>?(?:\s+["'(][^)]*)?\)/g, (_, text: string, address: string) => {
      const words = plain(text);
      return /^(?:https?:\/\/|mailto:)/i.test(address) ? keep(onLink({ text: words || address, address })) : words;
    })
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/\*(?=\S)(.+?)(?<=\S)\*/g, "$1")
    .replace(/(?<![\w])_(?=\S)(.+?)(?<=\S)_(?![\w])/g, "$1")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|ndash|mdash|middot|bull|#39);/g, (_, name: string) => ENTITIES[name])
    .replace(/(\d+)/g, (_, i: string) => kept[Number(i)])
    .replace(/\u00A0/g, " ")
    .trim();
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " ", ndash: "–", mdash: "—", middot: "·", bull: "•" };
const ALL_EMPHASIZED = /^(\*{1,3}|_{1,3})(?![\s*_])((?:(?!\1).)+)\1$/;
const STARTS_BOLD = /^(\*\*|__)(?=\S)(.+?)\1(.*)$/;
/** "**Databases:** PostgreSQL" names a list; it doesn't start an entry. */
const isLabel = (raw: string) => {
  const bold = raw.match(STARTS_BOLD);
  return bold !== null && (/:\s*$/.test(bold[2]) || /^\s*:/.test(bold[3])) && bold[3].replace(/^\s*:/, "").trim() !== "";
};

// ---- From text to lines and headings

/** Emoji have no place in the PDF's font. ©, ® and ™ do. */
const EMOJI = /(?![©®™])\p{Extended_Pictographic}[️‍\u{1F3FB}-\u{1F3FF}]*|[\u{1F1E6}-\u{1F1FF}]|️/gu;

function clean(source: string, notes: Set<string>): string[] {
  let text = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/^---\n[\s\S]*?\n(?:---|\.\.\.)\n/, "");
  // Again until nothing changes, because taking one comment out can leave another.
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(/<!--[\s\S]*?-->/g, "");
  }

  const addresses = new Map<string, string>();
  text = text.replace(/^ {0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+["'(].*)?$/gm, (_, name: string, address: string) => {
    addresses.set(name.toLowerCase(), address);
    return "";
  });
  if (addresses.size > 0) {
    text = text.replace(/\[([^\]]+)\]\[([^\]]*)\]/g, (whole, words: string, name: string) => {
      const address = addresses.get((name || words).toLowerCase());
      return address ? `[${words}](${address})` : whole;
    });
  }

  const pictures = /!\[[^\]]*\]\([^)]*\)|<img\b[^>]*>/gi;
  if (pictures.test(text)) {
    notes.add("Pictures were left out. You can add a photo to any block.");
    text = text.replace(/\[\s*!\[[^\]]*\]\([^)]*\)\s*\]\([^)]*\)/g, "").replace(pictures, "");
  }
  if (new RegExp(EMOJI.source, "u").test(text)) {
    notes.add("Emoji were left out.");
    text = text.replace(new RegExp(`(?:${EMOJI.source}) ?`, "gu"), "");
  }

  return text
    .replace(/<a\b[^>]*\bhref\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, address: string, words: string) => `[${words.trim()}](${address})`)
    .replace(/<h([1-6])\b[^>]*>\s*([\s\S]*?)\s*<\/h\1>/gi, (_, level: string, words: string) => `\n\n${"#".repeat(Number(level))} ${words.replace(/\s*\n\s*/g, " ")}\n\n`)
    .replace(/<(\/?)(?:b|strong)\b[^>]*>/gi, "**")
    .replace(/<(\/?)(?:i|em)\b[^>]*>/gi, "*")
    .replace(/<br\s*\/?>/gi, "  \n")
    .replace(/<li\b[^>]*>\s*/gi, "\n- ")
    .replace(/<\/?(?:p|div|center|ul|ol|table|tr|section|details|summary|hr)\b[^>]*>/gi, "\n\n")
    .replace(/<\/?(?:span|font|u|s|small|sup|sub|td|th|thead|tbody|li|kbd|picture|source)\b[^>]*>/gi, " ")
    .split("\n");
}

const isRule = (line: string) => /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line);

/** Also understands headings that are underlined with === or ---. */
function readParts(lines: string[]): Part {
  const top: Part = { heading: "", level: 0, lines: [], parts: [] };
  const open = [top];
  const addHeading = (heading: string, level: number) => {
    while (open.length > 1 && open.at(-1)!.level >= level) open.pop();
    const part: Part = { heading, level, lines: [], parts: [] };
    open.at(-1)!.parts.push(part);
    open.push(part);
  };
  // Without a single real heading, lines that only say "Education" do the job of one.
  const hasHeadings = lines.some((line, i) => /^ {0,3}#{1,6}\s+\S/.test(line) || (/^ {0,3}(?:={3,}|-{3,})\s*$/.test(line) && !!lines[i - 1]?.trim()));

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/^\s*(?:>\s?)+/, "");
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
    const next = lines[i + 1] ?? "";
    const into = open.at(-1)!.lines;
    if (heading) {
      if (heading[2]) addHeading(heading[2], heading[1].length);
    } else if (line.trim() && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) && /^ {0,3}(?:={3,}|-{3,})\s*$/.test(next) && !line.includes("|")) {
      addHeading(line.trim(), next.includes("=") ? 1 : 2);
      i++;
    } else if (!hasHeadings && SECTION.test(plain(line).replace(/:$/, ""))) {
      addHeading(plain(line).replace(/:$/, ""), 2);
    } else if (!line.trim() || isRule(line) || /^\s*(?:```|~~~)/.test(line) || /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+(?:\s*:?-{2,}:?)?\s*$/.test(line)) {
      into.push({ kind: "blank", raw: "" });
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      // The row above a table's divider only names its columns.
      if (/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+/.test(next)) continue;
      const cells = line.trim().slice(1, -1).split("|").map((cell) => cell.trim()).filter(Boolean);
      if (cells.length > 0) into.push({ kind: "bullet", raw: cells.length === 1 ? cells[0] : `${cells[0].replace(/:$/, "")}: ${cells.slice(1).join(" · ")}` });
    } else {
      addLine(into, line);
    }
  }
  return top;
}

function addLine(into: Line[], line: string) {
  const bullet = line.match(/^\s*(?:[-*+•▪◦‣]|\d{1,2}[.)])\s+(.*)$/);
  const hard = /(?: {2,}|\\)$/.test(line);
  const raw = (bullet ? bullet[1] : line).replace(/\\$/, "").trim();
  if (!raw) return;
  if (bullet) return void into.push({ kind: "bullet", raw: raw.replace(/^\[[ xX]\]\s+/, "") });
  const last = into.at(-1);
  // A long point that goes on in the next line.
  if (last?.kind === "bullet" && (/^\s{2,}/.test(line) || !(STARTS_BOLD.test(raw) || findRange(raw)))) last.raw += ` ${raw}`;
  else into.push({ kind: "text", raw, hard });
}

// ---- From lines to blocks

const isBlank = (line: Line) => line.kind === "blank";

/** Lines back to the text of a block: paragraphs with an empty line between them, and lists. */
function toText(lines: Line[], onLink?: (link: Link) => string): string | undefined {
  let text = "";
  lines.forEach((line, i) => {
    const before = lines[i - 1];
    if (line.kind === "blank") {
      if (text && !text.endsWith("\n\n")) text += text.endsWith("\n") ? "\n" : "\n\n";
      return;
    }
    const words = plain(line.raw, onLink);
    if (!words) return;
    if (text && !text.endsWith("\n")) text += line.kind === "bullet" || before?.kind === "bullet" || before?.hard ? "\n" : " ";
    if (text && before?.hard && line.kind === "text" && !text.endsWith("\n\n")) text += "\n";
    text += line.kind === "bullet" ? `- ${words}` : words;
  });
  return text.trim() || undefined;
}

/** A link in running text keeps its address beside it, because the text itself can't hold one. */
const withAddress = ({ text, address }: Link) => (text === address || text === address.replace(/^mailto:/, "") ? text : `${text} (${address.replace(/^mailto:/, "")})`);

function toTags(text: string): string[] | undefined {
  // Commas inside brackets belong to the skill: "AWS (S3, Lambda)".
  const tags = [...new Set(text.split(/[,;|·•](?![^()]*\))/).map((tag) => tag.trim().replace(/\.$/, "")).filter(Boolean))];
  return tags.length > 0 && tags.length <= MOST_TAGS && tags.every((tag) => tag.length <= LONGEST_TAG && tag.split(/\s+/).length <= 6) ? tags : undefined;
}

const labelled = (raw: string) => plain(raw).match(/^([^:|]{1,60}?)\s*:\s+(.+)$/);
/** "Yerevan, Armenia", "Austin, TX, USA (on-site)" or "Remote", but not "Acme, LLC". */
const isPlace = (text: string) =>
  /^(?:remote|hybrid|on-?site)\b/i.test(text) || (/^\p{Lu}[\p{L} .'-]+(?:,\s*\p{Lu}[\p{L} .'-]+){1,2}(?:\s*\([^)]*\))?$/u.test(text) && !COMPANY_ENDING.test(text.slice(text.indexOf(",") + 1).trim()));

function newBlock(text: BlockText, more: Partial<Block> = {}): Block {
  return { id: newId(), text: { en: text }, ongoing: false, tags: [], blocks: [], ...more };
}

const splitLine = (text: string) => text.split(/\s+[|·•]\s+/).map((piece) => piece.trim()).filter(Boolean);

/** "- BSc | Computer Science | Some University | 2014" */
const isBarred = ({ kind, raw }: Line) => kind === "bullet" && raw.split(/\s\|\s/).length > 2;
const LINKED_POINT = /^(?:\*\*)?(\[[^\]]+\]\(https?:[^\s)]+\))(?:\*\*)?(?:\s*[-–—:]\s*(.+))?$/;

/** Whether this line is the first of an entry, in a section that doesn't use headings for them. */
const startsEntry = (line: Line) => line.kind === "text" && line.raw.length <= 240 && ((STARTS_BOLD.test(line.raw) && !isLabel(line.raw)) || findRange(plain(line.raw)) !== undefined);

/** Cuts "**Engineer**, Acme, 2020 – 2022" and the lines under it into an entry of their own. */
function cutEntries(lines: Line[], isStart: (line: Line) => boolean): { own: Line[]; parts: Part[] } {
  const own: Line[] = [];
  const parts: Part[] = [];
  lines.forEach((line, i) => {
    const current = parts.at(-1);
    const bold = STARTS_BOLD.test(line.raw);
    const dated = (candidate: string) => findRange(plain(candidate)) !== undefined;
    // The second line of an entry often has the company or the dates, and belongs to the first.
    const continues = current !== undefined && current.lines.every(isBlank) && !dated(current.heading) && (bold ? !isBlank(lines[i - 1]) : true);
    if (isStart(line) && !continues) parts.push({ heading: line.raw, level: 7, lines: [], parts: [] });
    else (current?.lines ?? own).push(line);
  });
  return { own, parts };
}

function readBlock(part: Part, depth: number): Block {
  let link: string | undefined;
  const takeLink = (found: Link) => {
    // A section's text can have links to many things. An entry's first link is most likely the entry itself.
    if (depth > 1 && link === undefined && !found.address.startsWith("mailto:")) {
      link = found.address;
      return found.text;
    }
    return found.address === link ? found.text : withAddress(found);
  };
  const text: BlockText = {};
  let dates: Dates | undefined;
  let tags: string[] = [];
  let { lines } = part;
  let { parts } = part;
  const extra: Line[] = [];
  const fits = (value: string | undefined) => value !== undefined && value.length <= LONGEST_LINE;

  // "#### 2019 – 2021" under a title isn't an entry, it says when.
  const inner = parts[0] && readDetails(plain(parts[0].heading));
  if (depth > 1 && inner?.dates && inner.before.length + inner.after.length === 0) {
    lines = [{ kind: "text", raw: parts[0].heading, hard: true }, ...lines, { kind: "blank", raw: "" }, ...parts[0].lines];
    parts = [...parts[0].parts, ...parts.slice(1)];
  }

  const heading = plain(part.heading, takeLink);
  if (depth === 1) {
    text.title = heading.replace(/:$/, "");
  } else {
    const details = readDetails(heading);
    dates = details.dates;
    let names = [...details.before, ...details.after];
    if (names.length === 1) names = splitName(names[0]);
    // A degree on its own says little: "MSc, Computer Science".
    if (names.length > 1 && DEGREE.test(names[0]) && !isPlace(names[1])) names = [`${names[0]}, ${names[1]}`, ...names.slice(2)];
    const [title, ...others] = names;
    const [places, about] = [others.filter(isPlace), others.filter((name) => !isPlace(name))];
    Object.assign(text, { title, subtitle: about.join(" · ") || undefined, location: places.join(" · ") || undefined });
  }

  // A list of links, each with a few words about it, is a list of projects or the like.
  const points = lines.filter((line) => !isBlank(line));
  const isList = (test: (line: Line) => boolean) => depth === 1 && parts.length === 0 && points.length > 0 && points.every(test);
  if (isList(isBarred)) {
    parts = points.map(({ raw }) => ({ heading: raw, level: 7, lines: [], parts: [] }));
    lines = [];
  } else if (isList((line) => line.kind === "bullet" && LINKED_POINT.test(line.raw))) {
    parts = points.map(({ raw }) => {
      const [, name, about] = raw.match(LINKED_POINT)!;
      return { heading: name, level: 7, lines: about ? [{ kind: "text", raw: about, hard: true }] : [], parts: [] };
    });
    lines = [];
  }

  // Entries without headings of their own.
  if (parts.length === 0) {
    const isStart = depth === 1 ? startsEntry : (line: Line) => startsEntry(line) && STARTS_BOLD.test(line.raw) && findRange(plain(line.raw)) !== undefined;
    if (depth === 1 ? lines.some(isStart) : lines.filter(isStart).length > 1) ({ own: lines, parts } = cutEntries(lines, isStart));
  }

  if (depth > 1) {
    // The lines right under the title: who, when and where.
    let i = 0;
    for (; i < lines.length; i++) {
      const { kind, raw } = lines[i];
      if (kind === "blank") continue;
      if (kind === "bullet") break;
      const words = plain(raw);
      const place = words.match(/^(?:location|place):\s*(.+)$/i);
      if (place && !text.location) {
        text.location = place[1];
        continue;
      }
      // "Yerevan, Armenia | Online shop": the place goes with the title, and the rest starts the text.
      const places = /\s[|·•]\s/.test(words) && !STARTS_BOLD.test(raw) && !text.location && (dates || !findRange(words)) ? splitLine(words).filter(isPlace) : [];
      if (places.length > 0) {
        text.location = places.join(" · ");
        const others = splitLine(words).filter((piece) => !isPlace(piece));
        if (others.length > 0) extra.push({ kind: "text", raw: others.join(" · "), hard: true });
        continue;
      }
      const details = words.length <= LONGEST_LINE && !labelled(raw) ? readDetails(words) : undefined;
      const emphasized = ALL_EMPHASIZED.test(raw) && !/[.:]$/.test(words);
      if (!details || (!emphasized && !details.dates) || (details.dates && dates)) break;
      plain(raw, takeLink);
      dates ??= details.dates;
      const left: string[] = [];
      for (const [names, isAfter] of [[details.before, false], [details.after, true]] as const) {
        for (const name of names) {
          if (!text.location && (isPlace(name) || (isAfter && (text.subtitle || names.length === 1)))) text.location = name;
          else if (!text.title) text.title = name;
          else if (!text.subtitle) text.subtitle = name;
          else if (!text.location) text.location = name;
          else left.push(name);
        }
      }
      if (left.length > 0) extra.push({ kind: "text", raw: left.join(" · "), hard: true });
    }
    lines = lines.slice(i);
  }

  const rest: Line[] = [];
  const skills = depth === 1 && SKILLS.test(heading) ? readSkills(lines) : undefined;
  if (skills) {
    tags = skills.tags;
    parts = [...parts];
  } else {
    for (const line of lines) {
      const list = line.kind === "blank" ? null : labelled(line.raw);
      const found = list && depth > 1 && TAGS_LABEL.test(list[1]) ? toTags(list[2]) : undefined;
      const only = line.kind === "text" && link === undefined ? onlyLink(line.raw) : undefined;
      if (found && tags.length + found.length <= MOST_TAGS) tags = [...new Set([...tags, ...found])];
      else if (only) link = only;
      else rest.push(line);
    }
  }

  for (const key of ["title", "subtitle", "location"] as const) {
    if (text[key] && !fits(text[key])) {
      extra.push({ kind: "text", raw: text[key], hard: true });
      delete text[key];
    }
  }
  const body = [toText(extra), toText(rest, takeLink)].filter(Boolean).join("\n\n");
  const children = [...(skills?.blocks ?? []), ...flatten(parts, depth + 1).map((child) => readBlock(child, depth + 1))];
  return newBlock({ ...text, ...(body && { body }) }, { ...dates, link: link && link.length <= 500 ? link : null, tags, blocks: children });
}

/** Headings deeper than blocks can go sit side by side instead. */
const flatten = (parts: Part[], depth: number): Part[] =>
  depth < DEEPEST ? parts : parts.flatMap((part) => [{ ...part, parts: [] }, ...flatten(part.parts, depth)]);

/** "Engineer at Acme" and "Acme, Engineer" are two things. "Fast, safe and small" and "Acme, Inc." are one. */
function splitName(name: string): string[] {
  const at = name.match(/^(\p{Lu}.*?)\s+(?:at|@)\s+([\p{Lu}\d].*)$/u);
  if (at) return [at[1], at[2]];
  const comma = name.match(/^([^,]+),\s+([\p{Lu}\d].*)$/u);
  return comma && !COMPANY_ENDING.test(comma[2]) ? [comma[1], comma[2]] : [name];
}

function onlyLink(raw: string): string | undefined {
  const words = raw.replace(/^(?:\*\*|__)?(?:link|website|url|demo|repository|source|code)(?:\*\*|__)?:(?:\*\*|__)?\s*/i, "").trim();
  if (ADDRESS.test(words)) return words.startsWith("www.") ? `https://${words}` : words;
  let only: string | undefined;
  const left = plain(words, ({ address }) => {
    only ??= address;
    return "";
  });
  return left === "" && only && !only.startsWith("mailto:") ? only : undefined;
}

/** "Databases: PostgreSQL, Redis" becomes a group with those skills, and loose skills belong to the whole section. */
function readSkills(lines: Line[]): { tags: string[]; blocks: Block[] } | undefined {
  const tags: string[] = [];
  const blocks: Block[] = [];
  for (const line of lines) {
    if (line.kind === "blank") continue;
    const list = labelled(line.raw);
    const found = toTags(list ? list[2] : plain(line.raw));
    if (!found) return undefined;
    if (list) blocks.push(newBlock({ title: list[1] }, { tags: found }));
    else tags.push(...found);
  }
  return tags.length + blocks.length > 0 && tags.length <= MOST_TAGS ? { tags: [...new Set(tags)], blocks } : undefined;
}

// ---- The top of the resume

/** A line of contact details: an address, a phone number or profiles, with at most a few short words between them. */
function isContact(raw: string): boolean {
  const words = plain(raw, ({ text, address }) => `${text} ${address}`);
  if (CONTACT_LABEL.test(words) || isPlace(words)) return true;
  const all = words.split(/\s*[|·•,;]\s*|\s+[-–—]\s+/).filter(Boolean);
  const isOne = (piece: string) => EMAIL.test(piece) || PHONE.test(piece) || PROFILE.test(piece.trim()) || ADDRESS.test(piece.trim().split(/\s+/).at(-1)!);
  return all.some(isOne) && all.every((piece) => isOne(piece) || piece.length <= 40);
}

/** A line of contact details as plain words. A link that only has a label, such as "LinkedIn", gives its address instead. */
function contactWords(raw: string): string {
  return plain(raw.replace(/\[([^\]]*)\]\(<?([^)\s>]+)>?[^)]*\)/g, (_, label: string, address: string) => (/[.@]/.test(label) ? label : readableAddress(address.replace(/^mailto:/i, "")))));
}

export function readResume(source: string): ReadResume {
  const notes = new Set<string>();
  const top = readParts(clean(source, notes));
  const header: HeaderText = {};
  const contacts: string[] = [];

  let sections = top.parts;
  let intro = top.lines;
  while (sections[0] && DOCUMENT.test(plain(sections[0].heading))) {
    intro = [...intro, ...sections[0].lines];
    sections = [...sections[0].parts, ...sections.slice(1)];
  }
  const first = sections[0];
  if (first && !SECTION.test(plain(first.heading))) {
    // The first heading is the person's name, and often what they do beside it.
    const [name, ...role] = pieces(plain(first.heading)).filter((piece) => !DOCUMENT.test(piece));
    header.title = name ?? plain(first.heading);
    if (role.length > 0) header.subtitle = role.join(" · ");
    intro = [...intro, ...first.lines];
    sections = [...first.parts, ...sections.slice(1)];
    const second = sections[0];
    const isRole = second && !header.subtitle && second.parts.length === 0 && !SECTION.test(plain(second.heading)) && (second.lines.every(isBlank) || second.lines.some((line) => isContact(line.raw)));
    if (isRole && sections.length > 1) {
      header.subtitle = plain(second.heading);
      intro = [...intro, ...second.lines];
      sections = sections.slice(1);
    }
  }

  const summary: Line[] = [];
  intro.forEach((line, i) => {
    const next = intro[i + 1];
    const alone = !next || isBlank(next) || line.hard || isContact(next.raw);
    if (isBlank(line)) summary.push(line);
    else if (isContact(line.raw)) contacts.push(contactWords(line.raw));
    else if (!header.title && line.kind === "text" && plain(line.raw).length <= 60) header.title = plain(line.raw);
    else if (!header.subtitle && summary.every(isBlank) && line.kind === "text" && (alone || ALL_EMPHASIZED.test(line.raw)) && plain(line.raw).length <= 120 && !/[.!?]$/.test(plain(line.raw)))
      header.subtitle = plain(line.raw);
    else summary.push(line);
  });
  header.summary = toText(summary, withAddress);

  const blocks: Block[] = [];
  for (const section of sections) {
    const name = plain(section.heading).replace(/:$/, "");
    if (CONTACT_SECTION.test(name) && section.parts.length === 0) {
      contacts.push(...section.lines.filter((line) => !isBlank(line)).map((line) => contactWords(line.raw)));
    } else if (SUMMARY.test(name) && section.parts.length === 0 && !header.summary) {
      header.summary = toText(section.lines, withAddress);
    } else {
      blocks.push(readBlock(section, 1));
    }
  }

  // The line of places, numbers and addresses under the name stays the owner's own, word for word.
  if (contacts.length > 0) header.details = contacts.join(" · ");
  if (!header.title) notes.add("No name was found. Add it at the top of the page.");
  if (blocks.length === 0) notes.add("No sections were found. Start each one with a heading, such as “## Experience”.");
  return { body: { header: { en: Object.fromEntries(Object.entries(header).filter(([, value]) => value)) }, blocks }, notes: [...notes] };
}

/** The text of an uploaded file, or undefined if it isn't a text file. */
export function decodeText(bytes: Uint8Array): string | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes.includes(0)) return undefined;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
