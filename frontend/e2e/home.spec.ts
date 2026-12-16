import { LANGUAGES_ON } from "../src/content/languages";
import { expect, test, type Page } from "./browser";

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
    await expect(page).toHaveTitle(`${name} · Arkos`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test.describe("addresses that don't exist", () => {
  test.use({ allowedErrors: [/status of 404/] });
  test("get the site's own page, and say so to search engines", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("There's nothing here");
    await page.getByRole("link", { name: "Go to the homepage" }).click();
    await expect(page).toHaveTitle(/^Arkos: ./);
  });

  test("are in the visitor's language", async ({ page, baseURL }) => {
    test.skip(!LANGUAGES_ON, "languages are hidden");
    await page.context().addCookies([{ name: "arkos-language", value: "hy", url: baseURL! }]);
    expect((await page.goto("/no-such-page"))!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Այստեղ ոչինչ չկա");
    await expect(page.locator("html")).toHaveAttribute("lang", "hy");
  });
});

test("nothing about languages shows while they are hidden", async ({ page, baseURL }) => {
  test.skip(LANGUAGES_ON, "languages are shown");
  await page.context().addCookies([{ name: "arkos-language", value: "hy", url: baseURL! }]);
  // The test visitors come from Armenia, so this is when the offer or the apology would show.
  const counted = page.waitForResponse("**/api/visits");
  await page.goto("/projects");
  await counted;
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projects");
  await page.waitForTimeout(500);
  await expect(page.getByRole("complementary", { name: "Language" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Language/ })).toHaveCount(0);
});

test("the page never scrolls sideways", async ({ page }) => {
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("nothing about the visit is stored on the device", async ({ page, context }) => {
  for (const path of ["/", "/about", "/resume"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 10_000 });
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  }
});

/**
 * Test machines have no graphics card, so the site would end the opening at once. This makes it believe there is one.
 * With `hold`, the scene never finishes loading: the opening stays in its first moment, however slow the machine.
 */
async function pretendGraphicsCard(page: Page, { hold }: { hold: boolean }) {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: object) {
      return original.call(this, type, { ...options, failIfMajorPerformanceCaveat: false });
    } as typeof original;
  });
  if (hold) await page.route("**/crest-board.svg", () => {});
}

test.describe("opening animation", () => {
  test("can be skipped, which shows the page at once", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version");
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/", { waitUntil: "commit" });
    await expect.poll(() => intro(page)).toBe("play");
    await page.getByRole("button", { name: "Skip intro" }).click();
    expect(await intro(page)).toBe("done");
    await expect(page.getByRole("button", { name: "Skip intro" })).toBeHidden();
    await expect(page.getByRole("banner")).toHaveCSS("opacity", "1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1");
  });

  test("never hides the page for long, even if it can't load", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version");
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/", { waitUntil: "commit" });
    await expect.poll(() => intro(page)).toBe("play");
    await expect.poll(() => intro(page), { timeout: 10_000 }).toBe("done");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1");
  });

  test("the 3D scene loads and draws, or gives way on a slow machine, without errors", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version");
    // Drawing 3D without a graphics card takes a while to get going.
    test.setTimeout(120_000);
    await pretendGraphicsCard(page, { hold: false });
    const board = page.waitForResponse("**/crest-board.svg", { timeout: 60_000 });
    await page.goto("/", { waitUntil: "commit" });
    expect((await board).ok()).toBe(true);
    await expect.poll(() => intro(page), { timeout: 90_000 }).toBe("done");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1", { timeout: 20_000 });
  });

  test("a computer without a graphics card gets the still crest at once", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version anyway");
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await page.goto("/");
    const hasCard = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true }));
    test.skip(hasCard, "this machine has one");
    await expect.poll(() => intro(page), { timeout: 3000 }).toBe("done");
    expect(requests.some((url) => url.includes("crest-board"))).toBe(false);
  });

  test("plays again on every refresh, from the top of the page", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version");
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/", { waitUntil: "commit" });
    await page.waitForLoadState("domcontentloaded");
    await page.keyboard.press("Escape");
    await page.evaluate(() => scrollTo(0, 1200));
    for (let i = 0; i < 2; i++) {
      await page.reload({ waitUntil: "domcontentloaded" });
      expect(await intro(page)).toBe("play");
      // Still held down from pressing Ctrl+Shift+R.
      await page.keyboard.press("Control");
      expect(await intro(page)).toBe("play");
    }
    // Browsers ignore keys until a page has been drawn for the first time.
    await page.waitForFunction(() => performance.getEntriesByType("paint").length > 0);
    await page.keyboard.press("Escape");
    expect(await intro(page)).toBe("done");
    // Browsers put the old scroll position back a moment after loading.
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test("doesn't play when moving between pages, or on back and forward", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones get the still version");
    await page.goto("/projects");
    await page.getByRole("link", { name: "Arkos, home" }).click();
    const title = page.getByRole("heading", { level: 1 }).and(page.locator("h1.after-impact"));
    await expect(title).toBeVisible();
    expect(await intro(page)).toBeUndefined();
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
    await page.goForward();
    await expect(title).toBeVisible();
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
