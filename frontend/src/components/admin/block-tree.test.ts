import { expect, test } from "vitest";
import type { Block } from "@/lib/content";
import { canHaveChildren, findBlock, insertBlock, moveBlock, removeBlock, restoreBlock, stepBlock, updateBlock, withText } from "./block-tree";

const block = (id: string, ...blocks: Block[]): Block => ({ id, text: { en: { title: id } }, ongoing: false, tags: [], blocks });
/** "a(b c) d" */
const draw = (blocks: Block[]): string => blocks.map((b) => b.id + (b.blocks.length ? `(${draw(b.blocks)})` : "")).join(" ");

const page = () => [block("work", block("acme", block("api"), block("app")), block("beta")), block("school")];

test("blocks are found, changed and removed at any depth", () => {
  expect(findBlock(page(), "app")?.id).toBe("app");
  expect(findBlock(updateBlock(page(), "app", (b) => withText(b, { title: "New" })), "app")?.text.en.title).toBe("New");
  expect(draw(removeBlock(page(), "acme"))).toBe("work(beta) school");
});

test("a block can be added before, after or inside another", () => {
  expect(draw(insertBlock(page(), block("x"), "before", "beta"))).toBe("work(acme(api app) x beta) school");
  expect(draw(insertBlock(page(), block("x"), "after", "api"))).toBe("work(acme(api x app) beta) school");
  expect(draw(insertBlock(page(), block("x"), "inside", "school"))).toBe("work(acme(api app) beta) school(x)");
});

test("a moved block takes everything inside it along", () => {
  expect(draw(moveBlock(page(), "acme", "inside", "school")!)).toBe("work(beta) school(acme(api app))");
});

test("a block can't be moved into itself, or anywhere that isn't there", () => {
  expect(moveBlock(page(), "work", "inside", "api")).toBeNull();
  expect(moveBlock(page(), "work", "after", "work")).toBeNull();
  expect(moveBlock(page(), "work", "after", "missing")).toBeNull();
});

test("a removed block goes back to its place, and what changed since stays", () => {
  for (const id of ["work", "acme", "api", "app", "beta", "school"]) expect(draw(restoreBlock(removeBlock(page(), id), page(), id))).toBe(draw(page()));
  const changed = updateBlock(removeBlock(page(), "beta"), "api", (b) => withText(b, { body: "Written since" }));
  const back = restoreBlock(changed, page(), "beta");
  expect(findBlock(back, "api")?.text.en.body).toBe("Written since");
  expect(draw(back)).toBe("work(acme(api app) beta) school");
  // Its neighbours may have moved, and it is never there twice.
  expect(draw(restoreBlock([block("work", block("x")), block("school")], page(), "beta"))).toBe("work(beta x) school");
  expect(draw(restoreBlock([block("school")], page(), "beta"))).toBe("school beta");
  expect(draw(restoreBlock(page(), page(), "beta"))).toBe(draw(page()));
});

test("the buttons move one step, and stop at the edges", () => {
  expect(draw(stepBlock(page(), "school", "up")!)).toBe("school work(acme(api app) beta)");
  expect(draw(stepBlock(page(), "acme", "down")!)).toBe("work(beta acme(api app)) school");
  expect(draw(stepBlock(page(), "beta", "in")!)).toBe("work(acme(api app beta)) school");
  expect(draw(stepBlock(page(), "app", "out")!)).toBe("work(acme(api) app beta) school");
  expect(stepBlock(page(), "work", "up")).toBeNull();
  expect(stepBlock(page(), "school", "down")).toBeNull();
  expect(stepBlock(page(), "work", "in")).toBeNull();
  expect(stepBlock(page(), "work", "out")).toBeNull();
});

test("nothing can be nested more than five deep, counting what is inside it", () => {
  const deep = [block("1", block("2", block("3", block("4", block("5"))))), block("pair", block("child"))];
  expect(canHaveChildren(deep, "4")).toBe(true);
  expect(canHaveChildren(deep, "5")).toBe(false);
  expect(moveBlock(deep, "pair", "inside", "3")).not.toBeNull();
  expect(moveBlock(deep, "pair", "inside", "4")).toBeNull();
});
