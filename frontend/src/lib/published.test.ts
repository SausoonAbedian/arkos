// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";
import { getPublic } from "./published";

vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));

const api = vi.fn<() => Promise<Response>>();
vi.stubGlobal("fetch", api);
vi.spyOn(console, "error").mockImplementation(() => {});
afterEach(() => api.mockReset());

test("while the API can't answer, a page keeps its last good answer", async () => {
  api.mockResolvedValueOnce(Response.json({ user: "ani" }));
  expect(await getPublic("projects")).toEqual({ user: "ani" });
  api.mockResolvedValueOnce(new Response(null, { status: 500 }));
  expect(await getPublic("projects")).toEqual({ user: "ani" });
  api.mockRejectedValueOnce(new TypeError("fetch failed"));
  expect(await getPublic("projects")).toEqual({ user: "ani" });
});

test("a page that is gone stays gone, and one that was never there says so", async () => {
  api.mockResolvedValueOnce(Response.json({ user: "ani" }));
  await getPublic("leetcode");
  api.mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await getPublic("leetcode")).toBeNull();
  api.mockResolvedValueOnce(new Response(null, { status: 500 }));
  await expect(getPublic("leetcode")).rejects.toThrow("500");
});
