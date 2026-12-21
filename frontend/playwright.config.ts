import { defineConfig, devices } from "@playwright/test";

// Runs against an already running site: docker compose up --build --wait
// ARKOS_PORT is the port of a local copy. BASE_URL is for a real site, which the tests only look at.
const slow = !!process.env.CI;
const retries = slow ? 2 : 0;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["junit", { outputFile: "test-results/e2e.xml" }]] : "list",
  // GitHub's machines are slow and draw the animated homepage without a graphics card. There the tests run one at a
  // time and wait three times as long.
  ...(slow ? { workers: 1, timeout: 90_000, expect: { timeout: 15_000 } } : {}),
  use: { baseURL: process.env.BASE_URL ?? `http://localhost:${process.env.ARKOS_PORT ?? 3100}`, trace: "retain-on-failure" },
  projects: [
    // First, because it also fills the site: the homepage's cards show what is published in Admin.
    // Its tests build on each other and its account can be created once, so a second try could never pass.
    { name: "admin", testMatch: "admin.spec.ts", use: devices["Desktop Chrome"] },
    // These only look at the site, so on a slow machine a failed one is tried again before it counts.
    { name: "desktop", testMatch: "home.spec.ts", use: devices["Desktop Chrome"], dependencies: ["admin"], retries },
    { name: "phone", testMatch: "home.spec.ts", use: devices["Pixel 7"], dependencies: ["admin"], retries },
  ],
});
