import { textOf, type Block, type BlockText, type ContentBody } from "./content";

/** About always has these parts, in this order. They are stored as the page's blocks. */
export const ABOUT_PARTS = ["arkos", "person", "first", "second"] as const;

export const aboutTexts = ({ blocks }: ContentBody): BlockText[] => ABOUT_PARTS.map((_, i) => (blocks[i] ? textOf(blocks[i]) : {}));

/** Left out of the card. */
export const isEmptyPart = ({ title, subtitle, body }: BlockText) => ![title, subtitle, body].some((words) => words?.trim());

/** Changes one part. The ones that aren't there yet come from "fresh". */
export function withAboutPart({ blocks }: ContentBody, fresh: Block[], part: number, change: Partial<BlockText>): ContentBody {
  const all = ABOUT_PARTS.map((_, i) => blocks[i] ?? fresh[i]);
  return { header: {}, blocks: all.map((block, i) => (i === part ? { ...block, text: { en: { ...textOf(block), ...change } } } : block)) };
}
