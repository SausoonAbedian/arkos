import { expect, test } from "vitest";
import { formatDates, readableAddress, splitText, tagsIn, textOf, usesTag, type Block } from "./content";

const block = (tags: string[], ...blocks: Block[]): Block => ({ id: tags.join(), text: {}, ongoing: false, tags, blocks });

test("text splits into paragraphs and lists, the same way the downloads do it", () => {
  expect(splitText("One line\r\njoined.\r\n- first\r\n- second\r\n\r\nAfter.")).toEqual([
    { kind: "paragraph", text: "One line joined." },
    { kind: "list", items: ["first", "second"] },
    { kind: "paragraph", text: "After." },
  ]);
  expect(splitText("  \n ")).toEqual([]);
  expect(splitText(null)).toEqual([]);
});

test("dates read naturally", () => {
  const dates = (start?: string, end?: string, ongoing = false) => formatDates({ start, end, ongoing }, "Present", "en-GB");
  expect(dates("2021-03", "2023-11")).toBe("Mar 2021 – Nov 2023");
  expect(dates("2021", undefined, true)).toBe("2021 – Present");
  expect(dates("2021", "2021")).toBe("2021");
  expect(dates()).toBeUndefined();
});

test("a text that isn't translated yet shows in English, field by field", () => {
  const text = { en: { title: "Work", body: "Words" }, hy: { title: "Աշխատանք", body: " " } };
  expect(textOf({ ...block([]), text }, "hy")).toEqual({ title: "Աշխատանք", body: "Words" });
  expect(textOf({ ...block([]), text }, "ru")).toEqual({ title: "Work", body: "Words" });
});

test("tags are gathered from every level, most used first", () => {
  const blocks = [block(["C#"], block(["SQL", "C#"])), block(["SQL"]), block(["C#"])];
  expect(tagsIn(blocks)).toEqual(["C#", "SQL"]);
  expect(usesTag(blocks[0], "SQL")).toBe(true);
  expect(usesTag(blocks[2], "SQL")).toBe(false);
});

test("addresses are shown without the parts nobody reads", () => {
  expect(readableAddress("https://www.example.com/work/")).toBe("example.com/work");
});
