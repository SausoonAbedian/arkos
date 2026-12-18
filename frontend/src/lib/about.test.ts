import { expect, test } from "vitest";
import { aboutTexts, isEmptyPart, withAboutPart } from "./about";
import type { Block } from "./content";

const block = (id: string, title = ""): Block => ({ id, text: { en: { title } }, ongoing: false, tags: [], blocks: [] });
const fresh = [block("a", "Arkos"), block("b"), block("c", "Quality"), block("d", "Speed")];

test("the first change to an empty About makes all four parts", () => {
  const body = withAboutPart({ header: {}, blocks: [] }, fresh, 1, { title: "Ani" });
  expect(body.blocks.map(({ id }) => id)).toEqual(["a", "b", "c", "d"]);
  expect(aboutTexts(body).map(({ title }) => title)).toEqual(["Arkos", "Ani", "Quality", "Speed"]);
});

test("changing a part leaves the others, and its own other words, alone", () => {
  const before = withAboutPart({ header: {}, blocks: [] }, fresh, 2, { body: "Tested." });
  const after = withAboutPart(before, [], 2, { title: "Care" });
  expect(aboutTexts(after)[2]).toEqual({ title: "Care", body: "Tested." });
  expect(after.blocks.filter((_, i) => i !== 2)).toEqual(before.blocks.filter((_, i) => i !== 2));
});

test("a part with nothing but spaces counts as empty, and missing parts are empty", () => {
  expect(isEmptyPart({ title: " ", body: "\n" })).toBe(true);
  expect(isEmptyPart({ subtitle: "Founder" })).toBe(false);
  expect(aboutTexts({ header: {}, blocks: [] }).every(isEmptyPart)).toBe(true);
});
