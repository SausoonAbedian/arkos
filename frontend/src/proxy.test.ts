// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, expect, test, vi } from "vitest";
import { proxy } from "./proxy";

afterEach(() => vi.unstubAllEnvs());

test("passes the path and query on to the backend configured at run time", () => {
  vi.stubEnv("BACKEND_URL", "http://api:8080");
  const response = proxy(new NextRequest("http://localhost:3000/api/status?full=1"));
  expect(response.headers.get("x-middleware-rewrite")).toBe("http://api:8080/api/status?full=1");
});

test("cannot be pointed at another host through the path", () => {
  vi.stubEnv("BACKEND_URL", "http://api:8080");
  const response = proxy(new NextRequest("http://localhost:3000/api//evil.example/status"));
  expect(new URL(response.headers.get("x-middleware-rewrite")!).host).toBe("api:8080");
});

test("tells the backend which address the browser is at, whatever a page wrote there", () => {
  const response = proxy(new NextRequest("http://localhost:3000/api/admin/automatic-sign-in", { method: "POST", headers: { host: "evil.example", "X-Arkos-Host": "localhost:3000" } }));
  expect(response.headers.get("x-middleware-request-x-arkos-host")).toBe("evil.example");
});

test("pages are asked for again each time, so changes show", () => {
  const response = proxy(new NextRequest("http://localhost:3000/about"));
  expect(response.headers.get("x-middleware-rewrite")).toBeNull();
  expect(response.headers.get("cache-control")).toBe("private, no-cache");
});

test("says nothing about https unless the site's settings ask for it", () => {
  for (const address of ["/", "/api/status"]) {
    expect(proxy(new NextRequest(`http://localhost:3000${address}`)).headers.get("strict-transport-security")).toBeNull();
  }
});

test("tells browsers to stay on https for as long as the setting says, on pages and the API", () => {
  vi.stubEnv("HSTS_SECONDS", "86400");
  for (const address of ["/", "/resume", "/api/status"]) {
    expect(proxy(new NextRequest(`http://localhost:3000${address}`)).headers.get("strict-transport-security")).toBe("max-age=86400");
  }
});

test("a setting that is no whole number of seconds sends nothing", () => {
  for (const value of ["", "0", "-5", "1.5", "a year"]) {
    vi.stubEnv("HSTS_SECONDS", value);
    expect(proxy(new NextRequest("http://localhost:3000/")).headers.get("strict-transport-security")).toBeNull();
  }
});
