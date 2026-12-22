import type { Block, BlockText } from "@/lib/content";
import { newId } from "@/lib/new-id";

/** The API refuses anything deeper. */
export const MAX_DEPTH = 5;

export type Place = "before" | "inside" | "after";

export const newBlock = (title = "", blocks: Block[] = []): Block => ({
  id: newId(),
  text: { en: { title } },
  ongoing: false,
  tags: [],
  blocks,
});

export const withText = (block: Block, change: Partial<BlockText>): Block => ({
  ...block,
  text: { ...block.text, en: { ...block.text.en, ...change } },
});

export function findBlock(blocks: Block[], id: string): Block | undefined {
  for (const block of blocks) {
    const found = block.id === id ? block : findBlock(block.blocks, id);
    if (found) return found;
  }
}

/** The blocks from the top down to this one, itself included. */
export function pathTo(blocks: Block[], id: string): Block[] {
  for (const block of blocks) {
    if (block.id === id) return [block];
    const rest = pathTo(block.blocks, id);
    if (rest.length > 0) return [block, ...rest];
  }
  return [];
}

export function updateBlock(blocks: Block[], id: string, change: (block: Block) => Block): Block[] {
  return blocks.map((block) => (block.id === id ? change(block) : { ...block, blocks: updateBlock(block.blocks, id, change) }));
}

export function removeBlock(blocks: Block[], id: string): Block[] {
  return blocks.filter((block) => block.id !== id).map((block) => ({ ...block, blocks: removeBlock(block.blocks, id) }));
}

export function insertBlock(blocks: Block[], added: Block, place: Place, targetId: string): Block[] {
  return blocks.flatMap((block) => {
    if (block.id !== targetId) return [{ ...block, blocks: insertBlock(block.blocks, added, place, targetId) }];
    if (place === "before") return [added, block];
    if (place === "after") return [block, added];
    return [{ ...block, blocks: [...block.blocks, added] }];
  });
}

/**
 * Puts a removed block back where it stood in `before`, the blocks as they were, and leaves everything that changed since as it is.
 * It comes after the nearest neighbour above it that is still there, or first. Without its parent it goes to the end.
 */
export function restoreBlock(blocks: Block[], before: Block[], id: string): Block[] {
  const [removed, parent] = pathTo(before, id).toReversed();
  if (!removed || findBlock(blocks, id)) return blocks;
  const above = (parent?.blocks ?? before).slice(0, (parent?.blocks ?? before).findIndex((block) => block.id === id)).map((block) => block.id);
  const put = (siblings: Block[]) => siblings.toSpliced(siblings.findLastIndex((block) => above.includes(block.id)) + 1, 0, removed);
  if (!parent) return put(blocks);
  const depth = pathTo(blocks, parent.id).length;
  // The parent may be gone, or moved to where this no longer fits in it.
  if (depth === 0 || depth + height(removed) > MAX_DEPTH) return [...blocks, removed];
  return updateBlock(blocks, parent.id, (now) => ({ ...now, blocks: put(now.blocks) }));
}

const height = (block: Block): number => 1 + Math.max(0, ...block.blocks.map(height));

/** Moves a block with everything in it. Returns null if it can't go there: into itself, or too deep. */
export function moveBlock(blocks: Block[], id: string, place: Place, targetId: string): Block[] | null {
  const moved = findBlock(blocks, id);
  if (!moved || findBlock([moved], targetId)) return null;
  const depth = pathTo(blocks, targetId).length + (place === "inside" ? 1 : 0);
  if (depth === 0 || depth + height(moved) - 1 > MAX_DEPTH) return null;
  return insertBlock(removeBlock(blocks, id), moved, place, targetId);
}

export type Step = "up" | "down" | "in" | "out";

/** One step with a button: up or down among its neighbours, into the block above it, or out of the block around it. */
export function stepBlock(blocks: Block[], id: string, step: Step): Block[] | null {
  const path = pathTo(blocks, id);
  const parent = path.at(-2);
  const siblings = parent?.blocks ?? blocks;
  const index = siblings.findIndex((block) => block.id === id);
  const target = { up: siblings[index - 1], down: siblings[index + 1], in: siblings[index - 1], out: parent }[step];
  if (!target) return null;
  return moveBlock(blocks, id, ({ up: "before", down: "after", in: "inside", out: "after" } as const)[step], target.id);
}

export const canHaveChildren = (blocks: Block[], id: string) => pathTo(blocks, id).length < MAX_DEPTH;
