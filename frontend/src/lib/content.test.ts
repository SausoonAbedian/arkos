import { expect, test } from "vitest";
import { formatDates, readableAddress, splitText, tagsIn, usesTag, type ResumeEntry } from "./content";

const entry = (tags: string[], ...entries: ResumeEntry[]): ResumeEntry => ({ ongoing: false, text: [], tags, entries });

test("text splits into paragraphs and lists, the same way the downloads do it", () => {
  expect(splitText(["One line", " joined. ", "- first", "- second", "", "After."])).toEqual([
    { kind: "paragraph", text: "One line joined." },
    { kind: "list", items: ["first", "second"] },
    { kind: "paragraph", text: "After." },
  ]);
  expect(splitText(["  ", " "])).toEqual([]);
  expect(splitText([])).toEqual([]);
});

test("dates read naturally", () => {
  const dates = (start?: string, end?: string, ongoing = false) => formatDates({ start, end, ongoing }, "Present");
  expect(dates("2021-03", "2023-11")).toBe("Mar 2021 – Nov 2023");
  expect(dates("2021", undefined, true)).toBe("2021 – Present");
  expect(dates("2021", "2021")).toBe("2021");
  expect(dates()).toBeUndefined();
});

test("tags are gathered from every level, most used first", () => {
  const entries = [entry(["C#"], entry(["SQL", "C#"])), entry(["SQL"]), entry(["C#"])];
  expect(tagsIn(entries)).toEqual(["C#", "SQL"]);
  expect(usesTag(entries[0], "SQL")).toBe(true);
  expect(usesTag(entries[2], "SQL")).toBe(false);
});

test("addresses are shown without the parts nobody reads", () => {
  expect(readableAddress("https://www.example.com/work/")).toBe("example.com/work");
});
