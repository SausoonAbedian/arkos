import { defineConfig, devices } from "@playwright/test";

// Runs against an already running site: docker compose up --build --wait
export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["junit", { outputFile: "test-results/e2e.xml" }]] : "list",
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:3100", trace: "retain-on-failure" },
  projects: [
    // First, because it also fills the site: the homepage's cards show what is published in Admin.
    { name: "admin", testMatch: "admin.spec.ts", use: devices["Desktop Chrome"] },
    { name: "desktop", testMatch: "home.spec.ts", use: devices["Desktop Chrome"], dependencies: ["admin"] },
    { name: "phone", testMatch: "home.spec.ts", use: devices["Pixel 7"], dependencies: ["admin"] },
  ],
});
