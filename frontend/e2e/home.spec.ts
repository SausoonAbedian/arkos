import { expect, test } from "@playwright/test";

test("home page shows the brand and a healthy system", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Arkos" })).toBeVisible();
  await expect(page.getByLabel("System status").getByText("Running")).toHaveCount(3);
});

test("the backend is reachable only through /api", async ({ request }) => {
  const status = await request.get("/api/status");
  expect(status.ok()).toBe(true);
  expect(await status.json()).toMatchObject({ databaseReady: true });
  expect((await request.get("/health/ready")).status()).toBe(404);
});

test("pages carry the security headers", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-powered-by"]).toBeUndefined();
});
