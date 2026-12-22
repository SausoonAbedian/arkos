import { afterEach, expect, test, vi } from "vitest";
import { newId } from "./new-id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

test("an id is a proper one, and never the same twice", () => {
  expect(newId()).toMatch(UUID);
  expect(newId()).not.toBe(newId());
});

test("so it is at an address that isn't secure, where the browser makes none itself", () => {
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
  expect(newId()).toMatch(UUID);
  expect(newId()).not.toBe(newId());
});
