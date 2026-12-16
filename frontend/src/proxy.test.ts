// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, expect, test, vi } from "vitest";
import { proxy } from "./proxy";

const languages = vi.hoisted(() => ({ on: true }));
vi.mock("@/content/languages", async (original) => ({
  ...(await original<typeof import("@/content/languages")>()),
  get LANGUAGES_ON() {
    return languages.on;
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  languages.on = true;
});

const behind = (path: string, cookie?: string) => {
  const response = proxy(new NextRequest(`http://localhost:3000${path}`, cookie ? { headers: { cookie } } : undefined));
  return response.headers.get("x-middleware-rewrite") ?? response.headers.get("location");
};

test("passes the path and query on to the backend configured at run time", () => {
  vi.stubEnv("BACKEND_URL", "http://api:8080");
  const response = proxy(new NextRequest("http://localhost:3000/api/status?full=1"));
  expect(response.headers.get("x-middleware-rewrite")).toBe("http://api:8080/api/status?full=1");
});

test("pages keep their address, and the remembered language decides what is behind it", () => {
  expect(behind("/")).toBe("http://localhost:3000/en");
  expect(behind("/about")).toBe("http://localhost:3000/en/about");
  expect(behind("/about", "arkos-language=hy")).toBe("http://localhost:3000/hy/about");
  expect(behind("/about", "arkos-language=../admin")).toBe("http://localhost:3000/en/about");
  expect(behind("/made-up")).toBe("http://localhost:3000/en/missing");
  expect(behind("/hy/about?x=1")).toBe("http://localhost:3000/about?x=1");
});

test("everyone gets English while languages are hidden, whatever they chose before", () => {
  languages.on = false;
  expect(behind("/about", "arkos-language=hy")).toBe("http://localhost:3000/en/about");
  expect(behind("/hy/about")).toBe("http://localhost:3000/about");
});

test("cannot be pointed at another host through the path", () => {
  vi.stubEnv("BACKEND_URL", "http://api:8080");
  const response = proxy(new NextRequest("http://localhost:3000/api//evil.example/status"));
  expect(new URL(response.headers.get("x-middleware-rewrite")!).host).toBe("api:8080");
});
