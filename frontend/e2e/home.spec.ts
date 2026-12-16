import { expect, test as base, type Page } from "@playwright/test";

/** Every test also fails on any browser error, which includes anything the security policy blocks. */
const test = base.extend<{ page: Page }>({
  page: async ({ page }, provide) => {
    const problems: string[] = [];
    page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
    page.on("pageerror", (error) => problems.push(error.message));
    await provide(page);
    expect(problems).toEqual([]);
  },
});

const intro = (page: Page) => page.evaluate(() => document.documentElement?.dataset.intro);

test("home page shows the brand, what Arkos is, and the way to every page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("img", { name: /Arkos crest/ })).toBeAttached();
  await expect(page.getByRole("heading", { name: "What Arkos is" })).toBeAttached();
  for (const name of ["About", "Resume", "Projects", "LeetCode"]) {
    await expect(page.getByRole("main").getByRole("heading", { name, exact: true })).toBeAttached();
  }
});

test("every page in the menu opens", async ({ page, isMobile }) => {
  for (const name of ["About", "Resume", "Projects", "LeetCode"]) {
    await page.goto("/about");
    if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("navigation").getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page).toHaveTitle(`${name} · Arkos`);
  }
});

test("the page never scrolls sideways", async ({ page }) => {
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("nothing about the visit is stored on the device", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 10_000 });
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
});

test.describe("opening animation", () => {
  test("can be skipped, which shows the page at once", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version");
    await page.goto("/", { waitUntil: "commit" });
    await expect.poll(() => intro(page)).toBe("play");
    await page.getByRole("button", { name: "Skip intro" }).click();
    expect(await intro(page)).toBe("done");
    await expect(page.getByRole("button", { name: "Skip intro" })).toBeHidden();
    await expect(page.getByRole("banner")).toHaveCSS("opacity", "1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1");
  });

  test("ends by itself, even on a slow graphics card", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version");
    await page.goto("/", { waitUntil: "commit" });
    await expect.poll(() => intro(page), { timeout: 10_000 }).toBe("done");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1");
  });

  test("doesn't play again when coming back from another page", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version");
    await page.goto("/about");
    await page.getByRole("link", { name: "Arkos, home" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Built to lead" })).toBeVisible();
    expect(await intro(page)).toBeUndefined();
  });

  test("phones get the still crest and never download the 3D code", async ({ page, isMobile }) => {
    test.skip(!isMobile, "for phones");
    await expectStill(page);
  });

  test("visitors who turn animations off get the still crest", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectStill(page);
  });
});

async function expectStill(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/", { waitUntil: "networkidle" });
  expect(await intro(page)).toBeUndefined();
  await expect(page.getByRole("img", { name: /Arkos crest/ })).toBeVisible();
  // The live scene always loads the crest's circuit board first.
  expect(requests.some((url) => url.includes("crest-board"))).toBe(false);
}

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
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["content-security-policy"]).not.toContain("unsafe-eval");
  expect(headers["x-powered-by"]).toBeUndefined();
});
