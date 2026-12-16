import { expect, test } from "vitest";
import { addressOf } from "./home";

test("a button leads to a page or a section of the homepage, and nowhere else", () => {
  expect(addressOf("resume")).toBe("/resume");
  expect(addressOf("explore")).toBe("/#explore");
  expect(addressOf("//evil.example")).toBe("/");
});
