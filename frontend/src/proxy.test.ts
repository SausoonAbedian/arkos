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
  const response = proxy(new NextRequest("http://localhost:3000//evil.example/api/status"));
  expect(new URL(response.headers.get("x-middleware-rewrite")!).host).toBe("api:8080");
});
