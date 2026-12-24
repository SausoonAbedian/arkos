import { expect, test } from "vitest";
import { site } from "./site";

/** Every text in it, however deep. */
const textsIn = (part: object): string[] => Object.values(part).flatMap((value) => (typeof value === "string" ? [value] : textsIn(value)));

test("no text is empty, or has spaces left over at an end", () => {
  for (const text of textsIn(site)) expect(text.trim() && text).toBe(text.trim());
});

test("the ways to get in touch lead where they say", () => {
  const { email, linkedIn, gitHub } = site.contact;
  expect(email).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
  expect([linkedIn, gitHub].map((address) => new URL(address)).map(({ protocol, hostname }) => [protocol, hostname])).toEqual([["https:", "www.linkedin.com"], ["https:", "github.com"]]);
});
