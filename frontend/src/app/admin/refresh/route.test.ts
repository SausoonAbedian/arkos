import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CHANGED_IN_ADMIN } from "@/lib/remembered";
import { POST } from "./route";

const next = vi.hoisted(() => ({ revalidateTag: vi.fn(), later: [] as (() => Promise<void>)[] }));
vi.mock("next/cache", () => ({ revalidateTag: next.revalidateTag, cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => next.later.push(task) }));

const save = () => POST(new Request("https://arkos.test/admin/refresh", { method: "POST" }));

beforeEach(() => {
  vi.useFakeTimers();
  next.revalidateTag.mockClear();
  next.later.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("after a save the kept pages go at once, and again when a page that was being built is done", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));
  expect((await save()).status).toBe(204);
  expect(next.revalidateTag.mock.calls).toEqual([[CHANGED_IN_ADMIN, { expire: 0 }]]);
  const again = next.later[0]();
  await vi.advanceTimersByTimeAsync(3000);
  expect(next.revalidateTag).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  await again;
  expect(next.revalidateTag).toHaveBeenCalledTimes(2);
});

test("nobody but the admin can make them go", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
  expect((await save()).status).toBe(401);
  expect(next.revalidateTag).not.toHaveBeenCalled();
  expect(next.later).toHaveLength(0);
});
