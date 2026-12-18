import { defineConfig, devices } from "@playwright/test";

// Runs against an already running site: docker compose up --build --wait
const slow = !!process.env.CI;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["junit", { outputFile: "test-results/e2e.xml" }]] : "list",
  // GitHub's machines are slow and draw the animated homepage without a graphics card. There the tests run one at a
  // time, wait three times as long, and a test that fails is tried again before it counts.
  ...(slow ? { workers: 1, retries: 2, timeout: 90_000, expect: { timeout: 15_000 } } : {}),
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:3100", trace: "retain-on-failure" },
  projects: [
    // First, because it also fills the site: the homepage's cards show what is published in Admin.
    { name: "admin", testMatch: "admin.spec.ts", use: devices["Desktop Chrome"] },
    { name: "desktop", testMatch: "home.spec.ts", use: devices["Desktop Chrome"], dependencies: ["admin"] },
    { name: "phone", testMatch: "home.spec.ts", use: devices["Pixel 7"], dependencies: ["admin"] },
  ],
});
