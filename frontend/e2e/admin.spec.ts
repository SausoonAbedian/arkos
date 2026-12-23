import { devices, type Cookie } from "@playwright/test";
import { codeFor, createAccount, freshCode, signIn, type Account } from "./admin-account";
import { DRAFTED_NOTES } from "../src/content/changelog-drafts";
import { expect, test, type Page } from "./browser";

// These create an account and change content, so they only ever run against the local test copy of the site.
test.skip(!!process.env.BASE_URL, "never runs against a real site");
// Being turned away is expected here, and browsers log each refusal as an error.
test.use({ allowedErrors: [/status of (401|404|409|413|415|422)/] });

test.describe.configure({ mode: "serial" });

let account: Account;
let session: Cookie[];

test.beforeAll(async ({ browser }) => {
  account = await createAccount();
  const context = await browser.newContext();
  await signIn(await context.newPage(), account);
  session = await context.cookies();
  await context.close();
});

/** Signing in again for every test would run into the limit on sign-in attempts. */
async function openAdmin(page: Page, area = "resume") {
  await page.context().addCookies(session);
  await page.goto(`/admin#${area}`);
  await page.getByRole("button", { name: "Sign out" }).waitFor();
}

// Visitor pages arrive in a hidden container first, so their texts are looked for in "main", where people see them.
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible({ timeout: 10_000 });

/** A picture made in the browser, so no test files are needed. */
const picture = (page: Page, width: number, height: number) =>
  page.evaluate(
    async ([w, h]) => {
      const canvas = new OffscreenCanvas(w, h);
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#d4a24c";
      context.fillRect(0, 0, w, h);
      return [...new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())];
    },
    [width, height],
  );

test("a wrong password is turned away, without saying which part was wrong", async ({ page }) => {
  await page.goto("/admin");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill("not the right password");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "don't match" })).toBeVisible();
});

test("signing in takes the password and then a code, survives a reload, and signing out ends it", async ({ page, context }) => {
  await signIn(page, account);
  await page.reload();
  await expect(page.getByText(account.email)).toBeVisible();

  const cookie = (await context.cookies()).find(({ name }) => name === "__Host-arkos-admin");
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict" });

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a phone gets the same sign-in as a computer, and nothing of Admin before it", async ({ browser }) => {
  const phone = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
  await phone.goto("/admin");
  await expect(phone.getByLabel("Email")).toBeVisible();
  await expect(phone.getByLabel("Password")).toBeVisible();
  await expect(phone.getByRole("navigation", { name: "Admin" })).toHaveCount(0);
  expect(await phone.evaluate(async () => (await fetch("/api/admin/session", { headers: { "X-Arkos-Admin": "1" } })).status)).toBe(401);
  await phone.context().close();
});

test("search engines are told to stay away from Admin", async ({ page, request }) => {
  await page.goto("/admin");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /admin");
});

test("the menu stands beside every area in two groups, stays in view, and folds behind a button in a narrow window", async ({ page }) => {
  await openAdmin(page, "visits");
  const menu = page.getByRole("navigation", { name: "Admin" });
  await expect(menu.getByRole("heading")).toHaveText(["Site", "Running"]);
  await expect(menu.getByRole("link")).toHaveText(["Homepage", "Resume", "About", "Projects", "Changelog", "Contact", "Visits", "Performance", "Trackers", "Logs", "Backups"]);
  await expect(menu.getByRole("link", { name: "Visits" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Visits");

  await page.setViewportSize({ width: 1280, height: 400 });
  // The page is short until its counts have arrived.
  await page.getByRole("region", { name: "Page views" }).waitFor();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
  await expect(menu.getByRole("link", { name: "Homepage" })).toBeInViewport();
  // The next area starts at its top.
  await menu.getByRole("link", { name: "Trackers" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Trackers");
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await page.setViewportSize({ width: 1000, height: 720 });
  const button = page.getByRole("button", { name: "Menu" });
  await expect(menu).toBeHidden();
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await menu.getByRole("link", { name: "Contact" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Contact");
  await expect(menu).toBeHidden();
});

test("a resume is built from nested blocks, published, and downloaded", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/resume");
  await expect(visitor.getByRole("main").getByText("This page is being built.")).toBeVisible();

  await openAdmin(page);
  await page.getByLabel("Your name").fill("Ani Petrosyan");
  await page.getByLabel("What you do").fill("Backend engineer");
  await page.getByLabel("Details line").fill("Yerevan, Armenia | ani@example.test");
  await page.getByRole("button", { name: "Start with the usual resume sections" }).click();

  const blocks = page.getByRole("navigation", { name: "Blocks" });
  await blocks.getByRole("button", { name: "Experience" }).click();
  await page.getByRole("button", { name: "Add a block inside" }).click();
  await page.getByLabel("Title").fill("Example Works");
  await page.getByLabel("From: year").fill("2021");
  await page.getByLabel("From: month").selectOption("March");
  await page.getByLabel("Still going on").check();
  await page.getByLabel("Text", { exact: true }).fill("Led payments.\n\n- Cut costs by 40%");
  await page.getByLabel("Skills or tags").fill("C#, PostgreSQL");
  await page.getByRole("button", { name: "Add a block inside" }).click();
  await page.getByLabel("Title").fill("Warehouse system");
  // The last starter section is moved up one place.
  await blocks.getByRole("button", { name: "Languages" }).click();
  await page.getByRole("button", { name: "Move up" }).click();
  await saved(page);

  // Nothing is public before publishing, and a reload keeps the draft.
  await visitor.reload();
  await expect(visitor.getByRole("main").getByText("This page is being built.")).toBeVisible();
  await page.reload();
  await expect(blocks.getByRole("button")).toHaveText([
    "Top of the page", "Experience", "Example Works", "Warehouse system", "Education", "Projects", "Languages", "Skills",
  ]);

  await page.getByRole("button", { name: "Preview page" }).click();
  await expect(page.getByRole("heading", { name: "Ani Petrosyan" })).toBeVisible();
  await expect(page.getByText("Mar 2021 – Present")).toBeVisible();
  // Both files can be checked before anyone else sees them.
  for (const [name, fileName] of [["Designed PDF", "Ani-Petrosyan-Resume-Designed.pdf"], ["Plain PDF", "Ani-Petrosyan-Resume.pdf"]]) {
    const preview = page.waitForEvent("download");
    await page.getByRole("button", { name }).click();
    expect((await preview).suggestedFilename()).toBe(fileName);
  }

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published. Visitors see it now.")).toBeVisible();

  await visitor.reload();
  await expect(visitor.getByRole("heading", { level: 1, name: "Ani Petrosyan" })).toBeVisible();
  // The line under what they do, in their own words.
  await expect(visitor.getByRole("main").getByText("Yerevan, Armenia | ani@example.test", { exact: true })).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Warehouse system" })).toBeVisible();
  await expect(visitor.getByRole("listitem").filter({ hasText: /^Cut costs by 40%$/ })).toBeVisible();
  // The resume comes as two PDFs: one designed to be looked at, one plain for the software that reads resumes.
  for (const [name, fileName] of [["Designed PDF", "Ani-Petrosyan-Resume-Designed.pdf"], ["Plain PDF", "Ani-Petrosyan-Resume.pdf"]]) {
    const download = visitor.waitForEvent("download");
    await visitor.getByRole("link", { name }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(fileName);
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString("utf8").startsWith("%PDF")).toBe(true);
  }
  await expect(visitor.getByRole("list", { name: "Download the resume" }).getByRole("link")).toHaveCount(2);
  expect(await visitor.context().cookies()).toEqual([]);
  await visitor.context().close();
});

test("an uploaded Markdown resume becomes a draft to check", async ({ page }) => {
  await openAdmin(page);
  const blocks = page.getByRole("navigation", { name: "Blocks" });
  const before = await blocks.getByRole("button").allTextContents();
  const choose = (name: string, content: string | Buffer) =>
    page.getByLabel("Upload a Markdown file").setInputFiles({ name, mimeType: "text/markdown", buffer: Buffer.from(content) });

  await choose("photo.md", Buffer.from([0x89, 0x50, 0x00, 0x01]));
  await expect(page.getByRole("alert").filter({ hasText: "isn't a Markdown file" })).toBeVisible();

  const resume = "# Narek Sargsyan\n**Tester**\n\nnarek@example.com\n\n## Work\n### Tester | Sample | 2020 - Present\n- Found bugs\n\nSkills: Patience, SQL\n";
  await choose("narek.md", resume);
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(await blocks.getByRole("button").allTextContents()).toEqual(before);

  await choose("narek.md", resume);
  await page.getByRole("button", { name: "Replace the draft" }).click();
  // Straight to how it will look, with the line of contact details kept under the headline.
  await expect(page.getByRole("heading", { name: "Narek Sargsyan" })).toBeVisible();
  await expect(page.getByText("2020 – Present")).toBeVisible();
  await expect(page.getByText("narek@example.com", { exact: true })).toBeVisible();
  await saved(page);
  await expect(page.getByText("Visitors see an older version")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Back to editing" }).click();
  await expect(blocks.getByRole("button")).toHaveText(before);
  await saved(page);
});

test("a removed block can be brought back, and blocks can be dragged", async ({ page }) => {
  await openAdmin(page);
  const blocks = page.getByRole("navigation", { name: "Blocks" });
  await blocks.getByRole("button", { name: "Projects" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(blocks.getByRole("button", { name: "Projects" })).toBeHidden();
  // Undo brings back the block, not the page as it was: what was written since stays.
  await blocks.getByRole("button", { name: "Languages" }).click();
  await page.getByLabel("Text", { exact: true }).fill("Written after the removal");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(blocks.getByRole("button", { name: "Projects" })).toBeVisible();
  await expect(page.getByLabel("Text", { exact: true })).toHaveValue("Written after the removal");
  await page.getByLabel("Text", { exact: true }).fill("");

  await blocks.getByRole("button", { name: "Skills" }).dragTo(blocks.getByRole("button", { name: "Education" }), { targetPosition: { x: 60, y: 2 } });
  await expect(blocks.getByRole("button")).toHaveText([
    "Top of the page", "Experience", "Example Works", "Warehouse system", "Skills", "Education", "Projects", "Languages",
  ]);
  await saved(page);
});

test("a photo in the resume needs a description before visitors see it", async ({ page, browser }) => {
  await openAdmin(page);
  await page.getByRole("navigation", { name: "Blocks" }).getByRole("button", { name: "Example Works" }).click();
  const chooser = page.getByLabel("Add a photo");
  await chooser.setInputFiles({ name: "note.png", mimeType: "image/png", buffer: Buffer.from("<script>alert(1)</script>") });
  await expect(page.getByText("That file can't be used.")).toBeVisible();
  await chooser.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(await picture(page, 900, 600)) });
  await expect(page.getByRole("button", { name: "Remove photo" })).toBeVisible();
  await saved(page);

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Describe the photo, for people who can't see it.").first()).toBeVisible();
  await page.getByLabel("What the photo shows").fill("A golden rectangle");
  await saved(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published. Visitors see it now.")).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/resume");
  const photo = visitor.getByRole("main").getByRole("img", { name: "A golden rectangle" });
  await photo.scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await visitor.context().close();
});

test("About is a short form with a preview of the card, and the footer has an icon for each way to get in touch", async ({ page, browser }) => {
  test.setTimeout(60_000);
  // While there is no address, the privacy page has nobody to write to.
  const early = await (await browser.newContext()).newPage();
  await early.goto("/privacy");
  await expect(early.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(["What we count", "What we don't save", "On your device"]);
  await early.context().close();
  await openAdmin(page, "contact");
  await page.getByLabel("Email address").fill("ani@example.test");
  await page.getByLabel("GitHub").fill("github.com/ani");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Use the full address, starting with https://github.com/.")).toBeVisible();
  await page.getByLabel("GitHub").fill("https://github.com/ani");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();

  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "About" }).click();
  const part = (name: string) => page.getByRole("group", { name });
  // What is suggested at first, and the names the card has around the crest.
  await expect(part("Arkos box").getByLabel("Name")).toHaveValue("Arkos");
  await part("Your box").getByLabel("Name").fill("Ani Petrosyan");
  await part("Your box").getByLabel("Role").fill("Founder");
  await part("Your box").getByLabel("Text").fill("Builds software that people rely on.");
  // The preview has what was just typed. Nothing in it can be clicked or read aloud.
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.locator("[inert] h2")).toHaveText(["Arkos", "Ani Petrosyan", "Quality", "Speed"]);
  await expect(page.locator("[inert]").getByText("Builds software that people rely on.")).toBeVisible();
  await page.getByRole("button", { name: "Back to editing" }).click();
  // A part without words isn't shown.
  await part("Right section").getByLabel("Title").fill("");
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.locator("[inert] h2")).toHaveText(["Arkos", "Ani Petrosyan", "Quality"]);
  await saved(page);
  await page.reload();
  await expect(part("Your box").getByLabel("Role")).toHaveValue("Founder");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published. Visitors see it now.")).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/");
  const about = visitor.locator("#about");
  await expect(about.getByRole("heading", { level: 2 })).toHaveText(["Arkos", "Ani Petrosyan", "Quality"]);
  await expect(about.getByText("Founder", { exact: true })).toBeAttached();
  // The card has no contact links of its own. They are icons in the footer, on every page, and only the ones filled in.
  await expect(about.getByRole("link")).toHaveText(["More about me in my resume"]);
  const touch = visitor.getByRole("contentinfo").getByRole("list", { name: "Get in touch" });
  // A page keeps its footer for a few seconds, so the very first look at a page may still have the one from before.
  const email = (address: string) =>
    expect(async () => {
      await visitor.reload();
      await expect(touch.getByRole("link", { name: "Email" })).toHaveAttribute("href", `mailto:${address}`, { timeout: 1000 });
    }).toPass({ timeout: 20_000 });
  await email("ani@example.test");
  await expect(touch.getByRole("link")).toHaveCount(2);
  const gitHub = touch.getByRole("link", { name: "GitHub" });
  await expect(gitHub).toHaveAttribute("href", "https://github.com/ani");
  await expect(gitHub).toHaveAttribute("target", "_blank");
  await expect(touch.getByRole("link", { name: "Email" })).not.toHaveAttribute("target");

  // The very next visit has a change, without waiting for the page that was kept.
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Contact" }).click();
  await page.getByLabel("Email address").fill("hello@example.test");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();
  await email("hello@example.test");
  await visitor.goto("/projects");
  await email("hello@example.test");
  // The privacy page gives the same address for questions.
  await visitor.goto("/privacy");
  await expect(async () => {
    await visitor.reload();
    await expect(visitor.getByRole("main").getByRole("link", { name: "hello@example.test" })).toHaveAttribute("href", "mailto:hello@example.test", { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await visitor.context().close();
});

test("projects are picked and ordered in Admin, and shown on the site", async ({ page, browser }) => {
  await openAdmin(page);
  const areas = page.getByRole("navigation", { name: "Admin" });
  await areas.getByRole("link", { name: "Trackers" }).click();
  await page.getByLabel("GitHub username").fill("https://github.com/ani-example");
  await page.getByLabel("LeetCode username").fill("ani-example");
  await page.getByLabel("How often to refresh").selectOption("Every 6 hours");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("region", { name: "GitHub" }).getByText(/^Updated/)).toBeVisible({ timeout: 15_000 });

  await areas.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: "Add ledger to the site" }).click();
  await page.getByRole("button", { name: "Add route-planner to the site" }).click();
  await page.getByRole("button", { name: "Move route-planner up" }).click();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  // The changes are saved one after another, and "Saved" may still be there from an earlier one.
  await expect(async () => {
    await visitor.goto("/");
    await expect(visitor.locator("#projects").getByRole("heading", { level: 3 })).toHaveText(["route-planner", "ledger"], { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  // Two quick moves while saving is slow: the last one stands, here and on the site.
  let slow = true;
  await page.route("**/api/admin/projects", async (route) => {
    if (route.request().method() === "PUT" && slow) {
      slow = false;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  await page.getByRole("button", { name: "Move ledger up" }).click();
  await page.getByRole("button", { name: "Move route-planner up" }).click();
  // Long enough for the slow one to arrive, had it not been waited for.
  await page.waitForTimeout(3000);
  await page.reload();
  await expect(page.getByRole("list", { name: "On the site" }).getByRole("listitem")).toHaveText([/^route-planner/, /^ledger/]);
  // Languages arrive a moment after a project is added.
  await expect(async () => {
    await visitor.goto("/projects");
    await expect(visitor.getByRole("main").getByText("C# 90%")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(visitor.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(["route-planner", "ledger"]);
  await expect(visitor.getByText("Scribbles")).toBeHidden();
  await expect(visitor.getByRole("main").getByText(/^Updated .* Checked every 6 hours\.$/)).toBeVisible();
  await expect(visitor.getByRole("link", { name: "View the code: ledger" })).toHaveAttribute("href", "https://github.com/ani-example/ledger");
  await visitor.context().close();
});

test("LeetCode shows recent solves at first, and everything once there is a session", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const visitor = await (await browser.newContext()).newPage();
  // The first collection started when the username was saved, in the test before, and may still be running.
  await expect(async () => {
    await visitor.goto("/leetcode");
    await expect(visitor.getByRole("img", { name: "3 problems solved: 33% easy, 33% medium, 33% hard" })).toBeVisible({ timeout: 1000 });
    await expect(visitor.getByRole("main").getByText("Showing 2 of 3 so far.")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });

  await openAdmin(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Trackers" }).click();
  await page.getByLabel("LEETCODE_SESSION").fill("too short");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("That doesn't look like a LeetCode session.")).toBeVisible();
  await page.getByLabel("LEETCODE_SESSION").fill("made-up-session-for-browser-tests");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("A session is saved.")).toBeVisible();
  await expect(page.getByLabel("LEETCODE_SESSION")).toHaveValue("");

  // The list of problems is saved first, and then each problem's history, one by one. The failed tries come with
  // the history, so the page is complete once every problem shows its own.
  const problems = visitor.getByRole("table").last();
  await expect(async () => {
    await visitor.reload();
    await expect(problems.locator("tbody tr > :last-child")).toHaveText(["1", "1", "1"], { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  // Each column's heading sorts and filters it.
  await visitor.getByRole("button", { name: "Sort and filter No." }).click();
  await visitor.getByRole("button", { name: "Smallest first" }).click();
  await expect(problems.locator("tbody tr").first()).toContainText("Two Sum");
  await expect(problems.getByRole("columnheader", { name: "No." })).toHaveAttribute("aria-sort", "ascending");
  await visitor.getByLabel("Exactly").fill("146");
  await expect(visitor.getByRole("status").filter({ hasText: "1 of 3 problems" })).toBeVisible();
  await visitor.keyboard.press("Escape");
  await expect(visitor.getByLabel("Exactly")).toBeHidden();
  // One accepted submission and one failed try, each in its own column.
  await expect(problems.locator("tbody tr").first().getByRole("cell")).toHaveText(["146", /^LRU Cache/, "Medium", /\d{4}/, "1", "1"]);
  await visitor.getByRole("button", { name: "LRU Cache" }).click();
  const history = visitor.getByRole("list", { name: "Submissions to LRU Cache" });
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history).toContainText("Wrong Answer");
  await expect(history).toContainText("C# · 71 ms · 44 MB");
  await visitor.getByRole("button", { name: "Clear all filters" }).click();
  await expect(visitor.getByRole("status").filter({ hasText: "3 problems" })).toBeVisible();
  await visitor.getByRole("button", { name: "Sort and filter Difficulty" }).click();
  await visitor.getByRole("checkbox", { name: "Hard" }).check();
  await expect(visitor.getByRole("button", { name: "Trapping Rain Water" })).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Two Sum" })).toBeHidden();
  // A phone has no room for the last three columns. Their values are under each name, and "More filters" sorts and filters by them.
  const phone = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
  await phone.goto("/leetcode");
  const list = phone.getByRole("table").last();
  await expect(list.getByRole("columnheader", { name: "Failed" })).toBeHidden();
  await phone.getByRole("button", { name: "More filters" }).click();
  // Last solved is open at first.
  await phone.getByRole("button", { name: "Oldest first" }).click();
  await expect(list.locator("tbody tr").first()).toContainText("Trapping Rain Water");
  await expect(list.locator("tbody tr").first()).toContainText("1 accepted");
  await expect(list.locator("tbody tr").first()).toContainText("1 failed");
  await phone.getByRole("button", { name: "Failed", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Oldest first" })).toBeHidden();
  await phone.getByLabel("Exactly").fill("0");
  await expect(phone.getByText("No problem fits these filters.")).toBeVisible();
  await phone.getByLabel("Exactly").fill("1");
  await expect(phone.getByRole("status").filter({ hasText: /^3 problems$/ })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await phone.context().close();
  // The homepage asks for news every half a minute.
  await expect(async () => {
    await visitor.goto("/");
    await expect(visitor.locator("#leetcode").getByRole("listitem").filter({ hasText: "Trapping Rain Water" })).toBeAttached({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  expect(await visitor.context().cookies()).toEqual([]);
  await visitor.context().close();
});

test("visits and downloads are counted by the hour, narrowed in the filter panel, and exported", async ({ page, browser }) => {
  const visitor = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
  await visitor.goto("/projects");
  await visitor.getByRole("button", { name: "Menu" }).click();
  await visitor.getByRole("navigation").getByRole("link", { name: "Resume" }).click();
  await expect(visitor.getByRole("link", { name: "Plain PDF" })).toBeVisible();
  const download = visitor.waitForEvent("download");
  await visitor.getByRole("link", { name: "Plain PDF" }).click();
  await download;
  expect(await visitor.context().cookies()).toEqual([]);
  await visitor.context().close();

  await openAdmin(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Visits" }).click();
  const filters = page.getByRole("complementary", { name: "Filters" });
  const line = (list: string, name: string) => filters.getByRole("group", { name: list }).getByRole("checkbox").filter({ hasText: name });
  const chart = page.getByRole("region", { name: "Page views" });
  await expect(line("Pages", "Projects")).toBeVisible();
  await expect(line("Countries", "Armenia")).toBeVisible();
  await expect(line("Devices", "Phone")).toBeVisible();
  await expect(chart.getByText("One bar is one day.")).toBeVisible();

  // One day shows its hours, and the phone's two pages are in this one.
  await filters.getByRole("button", { name: "Today" }).click();
  await expect(chart.getByText("One bar is one hour.")).toBeVisible();
  await line("Devices", "Phone").click();
  await expect(line("Devices", "Phone")).toBeChecked();
  await expect(chart.getByText("2", { exact: true })).toBeVisible();
  // A list isn't narrowed by its own ticks, so the other devices stay to be ticked.
  await expect(line("Devices", "Desktop")).toBeVisible();
  await line("Pages", "Projects").click();
  await expect(chart.getByText("1", { exact: true })).toBeVisible();
  await chart.getByRole("slider").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(chart.getByRole("slider")).toHaveAttribute("aria-valuetext", /:\d\d: 1, Armenia 1$/);

  const file = async () => {
    const csv = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download as CSV" }).click();
    const saved = await csv;
    expect(saved.suggestedFilename()).toMatch(/^arkos-visits-.*\.csv$/);
    return (await (await saved.createReadStream()).toArray()).join("");
  };
  // The file follows the ticks.
  expect((await file()).trim().split("\r\n").slice(1)).toEqual([expect.stringMatching(/^\d{4}-\d\d-\d\d,\d\d:\d\d,\/projects,Armenia,Phone,1$/)]);
  await filters.getByRole("button", { name: "Clear filters" }).click();
  await expect(line("Devices", "Phone")).not.toBeChecked();
  // With nothing ticked it holds everything, downloads too.
  expect(await file()).toContain(",download:pdf,Armenia,Phone,1\r\n");

  await page.getByRole("button", { name: "Resume downloads" }).click();
  await expect(line("File", "Plain PDF")).toBeVisible();
  await expect(filters.getByRole("group", { name: "Pages" })).toBeHidden();
  await page.getByRole("button", { name: "Busiest hours" }).click();
  await expect(page.getByRole("region", { name: "Resume downloads" }).getByText("One bar is one hour of the day, with all chosen days added up.")).toBeVisible();

  // In a narrow window the filters fold away behind a button.
  await page.setViewportSize({ width: 740, height: 800 });
  await expect(filters).toBeHidden();
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(line("File", "Plain PDF")).toBeVisible();
});

test("a note written in Admin shows on the changelog's page, the homepage card and the menu, and nothing shows before that", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const visitor = await (await browser.newContext()).newPage();
  const menu = visitor.getByRole("navigation", { name: "Main" }).getByRole("link");
  const versions = visitor.getByRole("main").getByRole("heading", { level: 3 });

  // Without a published version there is no card, no entry in the menu and no page.
  await visitor.goto("/");
  await expect(visitor.locator("#leetcode")).toBeAttached();
  await expect(visitor.locator("#changelog")).toHaveCount(0);
  await expect(menu).toHaveText(["Resume", "Projects", "LeetCode"]);
  await visitor.goto("/changelog");
  await expect(visitor.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("There's nothing here");
  await expect(visitor.getByRole("banner")).toHaveCount(1);
  await expect(visitor.getByRole("contentinfo")).toHaveCount(1);

  await openAdmin(page, "changelog");
  await expect(page.getByText("No versions yet.")).toBeVisible();
  // A note drafted for a release is one click away, and then it is the owner's to correct.
  await page.getByRole("button", { name: "Add the drafted note for 1.0.0" }).click();
  await expect(page.getByLabel("Version number")).toHaveValue("1.0.0");
  await expect(page.getByLabel("Date it went live")).toHaveValue("2026-12-19");
  // As many changes as the note was drafted with, however many that is by now.
  const drafted = DRAFTED_NOTES.find(({ number }) => number === "1.0.0")!.changes.length;
  await expect(page.getByLabel("What it is about")).toHaveCount(drafted);
  await expect(page.getByRole("button", { name: "Add the drafted note for 1.0.0" })).toHaveCount(0);

  // One written by hand. Without a date it stays off the site, whatever is published.
  await page.getByRole("button", { name: "Add a version" }).click();
  await page.getByLabel("Version number").fill("1.0");
  await page.getByLabel("One sentence about it").fill("A small fix on the resume.");
  await page.getByRole("button", { name: "Add a change" }).click();
  await page.getByRole("group", { name: "Kind of change" }).getByRole("button", { name: "Fixed" }).click();
  await page.getByLabel("What it is about").fill("Resume");
  await page.getByLabel("What changed").fill("The golden line now follows you all the way down the page.");
  const list = page.getByRole("navigation", { name: "Versions" }).getByRole("button");
  await expect(list).toHaveText([/^1\.0\s*No date: not on the site$/, /^1\.0\.0\s*19 December 2026$/]);
  // Publishing asks for a whole version number.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Give the version three numbers, like 1.2.0.").first()).toBeVisible();
  await page.getByLabel("Version number").fill("1.0.1");
  await saved(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published. Visitors see it now.")).toBeVisible();
  await visitor.goto("/changelog");
  await expect(versions).toHaveText(["1.0.0"]);

  // Its date is the day it goes live. The preview shows the page as it will be.
  await page.getByLabel("Date it went live").fill("2026-12-28");
  await page.getByRole("button", { name: "Preview page" }).click();
  await expect(page.getByRole("main").getByRole("heading", { level: 3 })).toHaveText(["1.0.1", "1.0.0"]);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published. Visitors see it now.")).toBeVisible();
  // A reload keeps what was written.
  await page.reload();
  await expect(page.getByLabel("Version number")).toHaveValue("1.0.1");
  await expect(page.getByRole("group", { name: "Kind of change" }).getByRole("button", { name: "Fixed" })).toHaveAttribute("aria-pressed", "true");

  // The page: the newest version open, the older one closed, under their year.
  await visitor.goto("/changelog");
  await expect(visitor).toHaveTitle("Changelog · Arkos");
  await expect(versions).toHaveText(["1.0.1", "1.0.0"]);
  await expect(visitor.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(["2026"]);
  await expect(visitor.getByRole("main").getByText("28 December 2026")).toBeVisible();
  await expect(visitor.getByRole("main").getByText("Fixed", { exact: true })).toBeVisible();
  await expect(visitor.getByRole("main").getByText("The golden line now follows you all the way down the page.")).toBeVisible();
  const homepage = visitor.getByRole("main").getByRole("heading", { level: 4, name: "Homepage" });
  await expect(homepage).toBeHidden();
  await visitor.getByRole("button", { name: `Show ${drafted} changes` }).click();
  await expect(homepage).toBeVisible();
  await visitor.getByRole("button", { name: "Hide 1 change" }).click();
  await expect(visitor.getByRole("main").getByText("The golden line now follows you all the way down the page.")).toBeHidden();
  // Two versions fit on one page, so there are no page numbers.
  await expect(visitor.getByRole("navigation", { name: "Pages of versions" })).toHaveCount(0);

  // The menu and the homepage's card have it too. A page keeps its header for a few seconds.
  await expect(async () => {
    await visitor.goto("/");
    await expect(menu).toHaveText(["Resume", "Projects", "LeetCode", "Changelog"], { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  const card = visitor.locator("#changelog");
  await expect(card.getByRole("heading", { level: 2 })).toHaveText("Changelog");
  // Only the newest version, never filled up with older ones.
  await expect(card.getByRole("heading", { level: 3 })).toHaveText(["1.0.1"]);
  await expect(card.getByRole("heading", { level: 4 })).toHaveText(["Resume"]);
  await expect(card.getByText(/and \d+ more/)).toHaveCount(0);
  await card.getByRole("link", { name: "All changes" }).click();
  await expect(visitor).toHaveURL(/\/changelog$/);
  await visitor.context().close();
});

test("ten versions make a page of the changelog, and the homepage card shows four changes of the newest", async ({ page, browser }) => {
  // Twelve versions are too many to type. They go in the way Admin saves them.
  await openAdmin(page, "changelog");
  const headers = { "X-Arkos-Admin": "1" };
  const draft = await (await page.request.get("/api/admin/content/changelog", { headers })).json();
  const block = (title: string, more: object = {}) => ({ id: crypto.randomUUID(), text: { en: { title } }, ongoing: false, tags: [], blocks: [], ...more });
  const kinds = ["new", "fixed", "changed", "new", "fixed", "changed"];
  const added = [
    block("2.0.0", {
      start: "2027-03-02",
      text: { en: { title: "2.0.0", subtitle: "A big step" } },
      blocks: kinds.map((kind, i) => block(`Change ${i + 1}`, { kind, text: { en: { title: `Change ${i + 1}`, body: "What is different now." } } })),
    }),
    ...Array.from({ length: 9 }, (_, i) => block(`1.${i + 1}.0`, { start: `2027-01-0${i + 1}` })),
    // Still being written.
    block("3.0.0"),
  ];
  const save = await page.request.put("/api/admin/content/changelog", { headers, data: { body: { ...draft.body, blocks: [...draft.body.blocks, ...added] }, version: draft.version } });
  expect(save.status()).toBe(200);
  expect((await page.request.post("/api/admin/content/changelog/publish", { headers, data: await save.json() })).status()).toBe(204);
  expect((await page.request.post("/admin/refresh", { headers })).ok()).toBe(true);
  // Admin lists what has no date first, then the newest.
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Versions" }).getByRole("button")).toHaveCount(13);
  await expect(page.getByRole("navigation", { name: "Versions" }).getByRole("button").first()).toContainText("3.0.0");

  const visitor = await (await browser.newContext()).newPage();
  const versions = visitor.getByRole("main").getByRole("heading", { level: 3 });
  const pages = visitor.getByRole("navigation", { name: "Pages of versions" });
  await visitor.goto("/changelog");
  await expect(versions).toHaveText(["2.0.0", "1.9.0", "1.8.0", "1.7.0", "1.6.0", "1.5.0", "1.4.0", "1.3.0", "1.2.0", "1.1.0"]);
  await expect(visitor.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(["2027"]);
  await expect(pages.getByRole("link")).toHaveText(["1", "2", "Older"]);
  await expect(pages.getByRole("link", { name: "Page 1" })).toHaveAttribute("aria-current", "page");
  await pages.getByRole("link", { name: "Older" }).click();
  await expect(visitor).toHaveURL(/\/changelog\?page=2$/);
  await expect(versions).toHaveText(["1.0.1", "1.0.0"]);
  await expect(visitor.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(["2026"]);
  // Only the very newest version starts open.
  await expect(visitor.getByRole("button", { name: "Show 1 change" })).toBeVisible();
  await expect(pages.getByRole("link")).toHaveText(["Newer", "1", "2"]);
  await pages.getByRole("link", { name: "Newer" }).click();
  await expect(visitor).toHaveURL(/\/changelog$/);
  await expect(versions.first()).toHaveText("2.0.0");
  // A page past the last one, or one that isn't a number, leads nowhere.
  for (const address of ["/changelog?page=3", "/changelog?page=0", "/changelog?page=two"]) {
    await visitor.goto(address);
    await expect(visitor.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("There's nothing here");
  }

  await expect(async () => {
    await visitor.goto("/");
    await expect(visitor.locator("#changelog").getByRole("heading", { level: 3 })).toHaveText(["2.0.0"], { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  const card = visitor.locator("#changelog");
  await expect(card.getByRole("heading", { level: 4 })).toHaveText(["Change 1", "Change 2", "Change 3", "Change 4"]);
  await expect(card.getByText("and 2 more")).toBeVisible();
  await expect(card.getByText("2 March 2027")).toBeVisible();
  await visitor.context().close();
});

test("the headline and the subheadline are changed in Admin, and can't be empty", async ({ page, browser }) => {
  test.setTimeout(60_000);
  await openAdmin(page, "");
  // It is the first area, and the one Admin opens with.
  await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link").first()).toHaveText("Homepage");
  const headline = page.getByLabel("Headline", { exact: true });
  const subheadline = page.getByLabel("Subheadline", { exact: true });
  await expect(headline).toHaveValue("Built to lead");
  const original = await subheadline.inputValue();
  const save = () => page.getByRole("button", { name: "Save" }).click();
  const isSaved = () => expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();

  const context = await browser.newContext();
  const visitor = await context.newPage();
  const visitorSees = async (title: string, text: string) => {
    await visitor.goto("/");
    await expect(visitor).toHaveTitle(`Arkos: ${title}`);
    await expect(visitor.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(visitor.getByRole("main").getByText(text, { exact: true })).toBeAttached();
  };

  await headline.fill("Test headline");
  await expect(page.getByText("shows “Arkos: Test headline”")).toBeVisible();
  await subheadline.fill("Test subheadline");
  await save();
  await isSaved();
  await visitorSees("Test headline", "Test subheadline");

  for (const [field, name, text] of [[headline, "headline", "Test headline"], [subheadline, "subheadline", "Test subheadline"]] as const) {
    await field.fill("   ");
    await save();
    await expect(page.getByText(`The ${name} can't be empty.`)).toBeVisible();
    await expect(page.getByText("Not saved: something is still empty.")).toBeVisible();
    await expect(field).toBeFocused();
    await visitorSees("Test headline", "Test subheadline");
    await field.fill(text);
  }

  await headline.fill("Built to lead");
  await subheadline.fill(original);
  await save();
  await isSaved();
  await visitorSees("Built to lead", original);
  await page.reload();
  await expect(headline).toHaveValue("Built to lead");
  await context.close();
});

test("what was typed on Homepage, Contact and Trackers waits there until it is saved, and leaving Admin warns", async ({ page }) => {
  test.setTimeout(60_000);
  await openAdmin(page, "home");
  const open = (area: string) => page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: area }).click();
  const save = () => page.getByRole("button", { name: "Save", exact: true }).click();
  const headline = page.getByLabel("Headline", { exact: true });
  // Trackers has a part with this name too, but no field.
  const gitHub = page.getByRole("textbox", { name: "GitHub", exact: true });
  const leetCode = page.getByLabel("LeetCode username");
  const interval = page.getByLabel("How often to refresh");
  const session = page.getByLabel("LEETCODE_SESSION");
  /** Closes the page the way a person does, and stays when the browser asks. */
  const closingWarns = async () => {
    const asked = page.waitForEvent("dialog");
    await page.close({ runBeforeUnload: true });
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
  };

  await headline.fill("Not saved yet");
  await open("Contact");
  const before = await gitHub.inputValue();
  await gitHub.fill("github.com/ani-new");
  await open("Trackers");
  const user = await leetCode.inputValue();
  const often = await interval.inputValue();
  await leetCode.fill("someone-else");
  await interval.selectOption("720");
  await session.fill("a-secret");

  await open("Homepage");
  await expect(headline).toHaveValue("Not saved yet");
  await closingWarns();
  await headline.fill("Saved by the test");
  await save();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();
  await open("Contact");
  await expect(gitHub).toHaveValue("github.com/ani-new");
  // A refused save keeps it too.
  await save();
  await expect(page.getByText("Use the full address, starting with https://github.com/.")).toBeVisible();
  await open("Homepage");
  await expect(headline).toHaveValue("Saved by the test");
  await open("Contact");
  await expect(gitHub).toHaveValue("github.com/ani-new");
  await gitHub.fill("https://github.com/ani-new");
  await save();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();
  await open("Trackers");
  await expect(leetCode).toHaveValue("someone-else");
  await expect(interval).toHaveValue("720");
  // The session opens a whole account, so it is never kept.
  await expect(session).toHaveValue("");
  await closingWarns();
  await leetCode.fill(user);
  await save();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  // Everything is saved, so nothing asks before a reload, and the saved values are what comes back.
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  await page.reload();
  expect(asked).toEqual([]);
  await expect(interval).toHaveValue("720");
  await expect(leetCode).toHaveValue(user);
  await interval.selectOption(often);
  await save();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await open("Contact");
  await expect(gitHub).toHaveValue("https://github.com/ani-new");
  await gitHub.fill(before);
  await save();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();
  await open("Homepage");
  await expect(headline).toHaveValue("Saved by the test");
  await headline.fill("Built to lead");
  await save();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();
});

test("only the admin can make the site drop the pages it keeps", async ({ request }) => {
  expect((await request.post("/admin/refresh", { headers: { "X-Arkos-Admin": "1" } })).status()).toBe(401);
});

test("large photos get through, and ones over 10 MB are refused", async ({ page }) => {
  await openAdmin(page);
  const send = (bytes: number) =>
    page.evaluate(async (size) => {
      // Random bytes don't compress, so this reaches the API at full size.
      const body = new Uint8Array(size);
      for (let at = 0; at < size; at += 65_536) crypto.getRandomValues(body.subarray(at, Math.min(at + 65_536, size)));
      return (await fetch("/api/admin/photos", { method: "POST", headers: { "X-Arkos-Admin": "1" }, body })).status;
    }, bytes);
  // Not a photo, so 415 proves that all of it arrived and was looked at.
  expect(await send(10 * 1024 * 1024 - 10)).toBe(415);
  expect(await send(10 * 1024 * 1024 + 10)).toBe(413);
});

test("text typed right before leaving a page is there on coming straight back, also when saving is slow", async ({ page }) => {
  await openAdmin(page);
  const areas = page.getByRole("navigation", { name: "Admin" });
  const field = page.getByLabel("What you do");
  await field.waitFor();
  const before = await field.inputValue();
  await page.route("**/api/admin/content/resume", async (route) => {
    if (route.request().method() === "PUT") await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await field.fill("Typed right before leaving");
  await areas.getByRole("link", { name: "Contact" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Contact");
  await areas.getByRole("link", { name: "Resume" }).click();
  await expect(field).toHaveValue("Typed right before leaving");
  // The next change builds on it, instead of being refused as one from another window.
  await field.fill(before);
  await saved(page);
});

test("what is typed while publishing isn't called published", async ({ page }) => {
  await openAdmin(page, "about");
  const role = page.getByLabel("Role").first();
  await role.waitFor();
  const before = await role.inputValue();
  await role.fill("Published words");
  await saved(page);
  await page.route("**/api/admin/content/about/publish", async (route) => {
    const answer = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.fulfill({ response: answer });
  });
  const publish = page.getByRole("button", { name: /^Publish/ });
  await publish.click();
  await role.fill("Typed while publishing");
  await expect(page.getByText("Draft saved · Visitors see an older version")).toBeVisible({ timeout: 10_000 });
  await expect(publish).toBeEnabled();
  await role.fill(before);
  await saved(page);
  await publish.click();
  await expect(page.getByText("Draft saved · Visitors see this version")).toBeVisible({ timeout: 10_000 });
});

test("the save bar covers the text that scrolls under it", async ({ page }) => {
  for (const area of ["resume", "about", "changelog"]) {
    await openAdmin(page, area);
    const bar = page.getByRole("status").filter({ hasText: "Draft saved" }).locator("..");
    await expect(bar).toHaveCSS("position", "sticky");
    await expect(bar).toHaveCSS("opacity", "1");
    // Drawn on a canvas, because a browser can write the same color in many ways. 255 is fully solid.
    const solid = await bar.evaluate((element) => {
      const context = new OffscreenCanvas(1, 1).getContext("2d")!;
      context.fillStyle = getComputedStyle(element).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3];
    });
    expect(solid, area).toBe(255);
  }
});

test("two windows can't overwrite each other", async ({ page, context }) => {
  await openAdmin(page);
  const other = await context.newPage();
  await other.goto("/admin#resume");
  await other.getByLabel("What you do").fill("Changed in the other window");
  await saved(other);
  await page.getByLabel("What you do").fill("Changed here");
  await expect(page.getByText("this page was changed in another window")).toBeVisible();
  await page.getByRole("button", { name: "Load the newer version" }).click();
  await expect(page.getByLabel("What you do")).toHaveValue("Changed in the other window");
});

test("the Performance page draws what Azure measured, shows one minute in full, looks closer and back, and hands the minutes over as a file", async ({ page }) => {
  await openAdmin(page, "performance");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Performance");
  await expect(page.getByRole("button", { name: "6 hours" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Every minute is one point. Click a minute to see it in full.")).toBeVisible();

  // The made-up Azure has one busy minute, 90 minutes ago. The box starts with it, in full.
  const box = page.getByRole("region", { name: "One minute" });
  const row = (name: string) => box.getByRole("row").filter({ hasText: name });
  await expect(box.getByText("the busiest minute of this period")).toBeVisible();
  await expect(row("Website")).toHaveText(/Website\s*412\s*21\s*24\s*2,356 ms\s*98%\s*61%/);
  await expect(row("API")).toHaveText(/API\s*290\s*0\s*8\s*1,512 ms\s*66%\s*49%/);
  await expect(row("Database")).toHaveText(/Database\s*40%\s*51%/);
  await expect(box.getByText("The database has 287 processor credits left.")).toBeVisible();
  await expect(box.getByText("Nothing was logged.")).toBeVisible();

  // Five charts on one time line, each with the highest point of what is ticked.
  const chart = (name: string) => page.getByRole("region", { name, exact: true }).getByRole("img");
  await expect(page.getByRole("img")).toHaveCount(5);
  await expect(chart("Requests")).toHaveAccessibleName("Requests, per minute. Highest: Website 412, API 290.");
  await expect(chart("Failed requests")).toHaveAccessibleName(/Highest: Website 24, API 8\.$/);
  await expect(chart("Processor")).toHaveAccessibleName(/Highest: Website 98%, API 66%, Database 40%\.$/);
  await page.getByRole("checkbox", { name: "Database" }).click();
  await expect(chart("Processor")).toHaveAccessibleName(/Highest: Website 98%, API 66%\.$/);
  await page.getByRole("checkbox", { name: "API" }).click();
  // The last part stays ticked: charts of nothing say nothing.
  await page.getByRole("checkbox", { name: "Website" }).click();
  await expect(page.getByRole("checkbox", { name: "Website" })).toBeChecked();
  await expect(chart("Requests")).toHaveAccessibleName(/Highest: Website 412\.$/);
  await page.getByRole("checkbox", { name: "API" }).click();
  await page.getByRole("checkbox", { name: "Database" }).click();

  // Another minute, with the arrows, and back to the busiest.
  await box.getByRole("button", { name: "Minute before" }).click();
  await expect(box.getByText("the minute you picked")).toBeVisible();
  await expect(row("Website")).not.toHaveText(/Website\s*412/);
  await box.getByRole("button", { name: "Busiest minute" }).click();
  await expect(row("Website")).toHaveText(/Website\s*412/);

  // A long range shows the highest minute of each stretch, and the busiest minute is still found.
  await page.getByRole("button", { name: "7 days" }).click();
  await expect(page.getByText("One point is the highest minute of 15 minutes. Drag across a chart to look closer.")).toBeVisible();
  await expect(chart("Requests")).toHaveAccessibleName(/Highest: Website 412, API 290\.$/);
  await expect(row("Website")).toHaveText(/Website\s*412\s*21\s*24/);
  await page.getByRole("button", { name: "93 days" }).click();
  await expect(page.getByText("One point is the highest minute of 6 hours. Drag across a chart to look closer.")).toBeVisible();
  await expect(chart("Requests")).toHaveAccessibleName(/Highest: Website 412, API 290\.$/);

  // Dragging across a chart looks closer, and Back returns.
  const period = page.locator("main p.font-display").first();
  const wide = (await period.textContent())!;
  const area = (await chart("Requests").boundingBox())!;
  await page.mouse.move(area.x + area.width * 0.5, area.y + 30);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.8, area.y + 30, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
  await expect(period).not.toHaveText(wide);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(period).toHaveText(wide);
  await expect(page.getByRole("button", { name: "Back" })).toBeHidden();

  // The file has a row for every minute, with the busy one in it.
  await page.getByRole("button", { name: "6 hours" }).click();
  await expect(page.getByText("Every minute is one point.")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download as CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^arkos-performance-\d{4}-\d\d-\d\d-\d{4}-to-\d{4}-\d\d-\d\d-\d{4}\.csv$/);
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  const lines = Buffer.concat(chunks).toString("utf8").trimEnd().split("\r\n");
  expect(lines).toHaveLength(361);
  expect(lines[0]).toContain("Time,UTC offset,Website requests,Website not found,Website failed,");
  expect(lines.filter((line) => line.endsWith(",412,21,24,2356,98,61,290,0,8,1512,66,49,40,51,287"))).toHaveLength(1);
  // Six of the minutes had no numbers: their cells are empty, not zero.
  expect(lines.filter((line) => /^[\d: -]+,[+-]\d\d:\d\d,{15}$/.test(line)).length).toBeGreaterThanOrEqual(6);

  // In a narrow window the filters fold away, and the box turns its numbers the other way round.
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(page.getByRole("button", { name: "Filters" })).toHaveAttribute("aria-expanded", "false");
  await expect(row("Requests")).toHaveText(/Requests\s*412\s*290/);
  await expect(row("Processor")).toHaveText(/Processor\s*98%\s*66%\s*40%/);
  // On phones, the smallest too, the numbers stay inside their box.
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const table = page.getByRole("table").filter({ visible: true }).first();
    expect(await table.evaluate((element) => element.getBoundingClientRect().right <= element.parentElement!.getBoundingClientRect().right + 0.5), `at ${width} px`).toBe(true);
  }
});

test("the log lists what happened with the newest first, for a range down to the second, and hands it over as a file", async ({ page }) => {
  await openAdmin(page, "logs");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Logs");
  await expect(page.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
  const rows = page.getByRole("table").getByRole("row");
  const row = (event: string) => rows.filter({ hasText: event });
  const total = page.getByText(/^[\d,]+ entr(y|ies)$/).filter({ visible: true });
  const file = page.getByRole("button", { name: "Download as CSV" });

  // Fifty at a time, until everything the tests before this one did is on the page.
  const count = Number((await total.textContent())!.replace(/\D/g, ""));
  for (let shown = 50; shown < count; shown += 50) {
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(rows).toHaveCount(Math.min(shown + 50, count) + 1);
  }
  await expect(rows).toHaveCount(count + 1);
  await expect(page.getByRole("button", { name: "Show more" })).toBeHidden();
  await expect(row("Account command on the server").last()).toContainText("account created");
  await expect(row("Sign-in failed").last()).toContainText("Warning");
  await expect(row("Sign-in failed").last()).toContainText("wrong password");
  await expect(row("Signed in").last()).toContainText("Important");
  await expect(row("Signed out").last()).toBeVisible();
  await expect(row("Content published").last()).toContainText(/(Resume|About|Changelog), version \d+/);
  await expect(row("Settings saved").last()).toBeVisible();
  const times = await page.getByRole("table").locator("time").evaluateAll((all) => all.map((time) => time.getAttribute("datetime")!));
  expect(times).toEqual([...times].sort().reverse());

  // A range with nothing in it says so, and has no file.
  await page.getByLabel("From").fill("2020-01-01T00:00:01");
  await page.getByLabel("To").fill("2020-01-02T00:00:01");
  await expect(page.getByText("No entries in this range.")).toBeVisible();
  await expect(total).toHaveText("0 entries");
  await expect(page.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "false");
  await expect(file).toBeDisabled();
  await page.getByLabel("From").fill("2020-01-03T00:00:01");
  await expect(page.getByRole("alert").filter({ hasText: "From is later than To." })).toBeVisible();
  await expect(file).toBeDisabled();

  // The whole log has no start.
  await page.getByRole("button", { name: "Everything" }).click();
  await expect(page.getByLabel("From")).toHaveValue("");
  await expect(total).toHaveText(`${count} entries`);
  const download = page.waitForEvent("download");
  await file.click();
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/^arkos-log-up-to-\d{4}-\d\d-\d\d\.csv$/);
  const lines = (await (await saved.createReadStream()).toArray()).join("").split("\r\n");
  expect(lines[0]).toBe("\uFEFFTime,UTC offset,Level,Area,Event,Details");
  // Every entry, not only the fifty on the page, each with how far its time is from UTC.
  expect(lines).toHaveLength(count + 2);
  expect(lines).toContainEqual(expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,[+-]\d\d:\d\d,Warning,Sign-in,Sign-in failed,wrong password$/));
  expect(lines).toContainEqual(expect.stringMatching(/,Important,Sign-in,Account command on the server,account created$/));

  // The download is in the log itself from then on.
  await page.reload();
  await expect(rows.nth(1)).toContainText("Log file downloaded");

  // In a window under 800 px the table keeps its columns and scrolls sideways by itself. Phones get another layout, tested below.
  await page.setViewportSize({ width: 700, height: 800 });
  await expect(rows.nth(1)).toBeVisible();
  const table = page.getByRole("table");
  expect(await table.evaluate((element) => element.parentElement!.scrollWidth > element.parentElement!.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("on a phone every page fits, a block of the resume opens right under the folded list, and the log shows what happened", async ({ browser }) => {
  const phone = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
  await openAdmin(phone, "home");
  const menu = phone.getByRole("navigation", { name: "Admin" });
  const areas = ["Homepage", "Resume", "About", "Projects", "Changelog", "Contact", "Visits", "Performance", "Trackers", "Logs", "Backups"];
  for (const area of areas) {
    await phone.getByRole("button", { name: "Menu" }).tap();
    await menu.getByRole("link", { name: area }).tap();
    await expect(phone.getByRole("heading", { level: 1 })).toHaveText(`Admin: ${area}`);
    await expect(menu).toBeHidden();
    await phone.waitForLoadState("networkidle");
    expect(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth), area).toBe(0);
  }

  await phone.goto("/admin#resume");
  const picker = phone.getByRole("button", { name: /^Blocks: / });
  const list = phone.getByRole("navigation", { name: "Blocks" });
  await expect(picker).toHaveText("Blocks: Top of the page");
  await expect(list).toBeHidden();
  await picker.tap();
  // The last one is the furthest from its form.
  const block = list.getByRole("button").last();
  const name = (await block.textContent())!;
  await block.tap();
  await expect(list).toBeHidden();
  await expect(picker).toHaveText(`Blocks: ${name}`);
  await expect(phone.getByRole("heading", { level: 2, name, exact: true })).toBeInViewport();

  // A tap on a bar shows its numbers, and they stay after the finger is gone.
  await phone.goto("/admin#visits");
  const bars = phone.getByRole("slider");
  await bars.locator("> *").last().tap();
  await expect(bars).toHaveAttribute("aria-valuetext", /: \d+/);

  await phone.goto("/admin#logs");
  await expect(phone.getByRole("table")).toBeHidden();
  const today = phone.getByRole("region", { name: "Today" });
  await expect(today.getByRole("listitem").first()).toContainText(/\d\d:\d\d/);
  await phone.getByRole("button", { name: "Everything" }).tap();
  while (await phone.getByRole("button", { name: "Show more" }).isVisible()) {
    const before = await phone.getByRole("listitem").count();
    await phone.getByRole("button", { name: "Show more" }).tap();
    await expect.poll(() => phone.getByRole("listitem").count()).toBeGreaterThan(before);
  }
  const failed = phone.getByRole("listitem").filter({ hasText: "Sign-in failed" }).last();
  await expect(failed).toContainText("Sign-in, wrong password");
  await expect(failed.getByRole("img", { name: "Warning" })).toBeVisible();
  await phone.context().close();
});

test("a backup is made, downloaded, opened with its key and put back, and nothing is replaced without the key and the code", async ({ page }) => {
  test.slow();
  await openAdmin(page, "backups");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Backups");
  const box = page.getByRole("dialog");
  const rows = page.getByRole("table").getByRole("row");
  const contact = () => page.evaluate(async () => ((await (await fetch("/api/contact")).json()) as { email: string | null }).email);
  const bytes = async (download: Promise<import("@playwright/test").Download>) => {
    const saved = await download;
    return { name: saved.suggestedFilename(), content: Buffer.concat((await (await saved.createReadStream()).toArray()) as Buffer[]) };
  };

  // Backups start with a key. It is made in the browser, shown once, and has to be pasted back before anything starts.
  await expect(page.getByRole("heading", { name: "Backups start with a backup key" })).toBeVisible();
  await page.getByRole("button", { name: "Create the backup key" }).click();
  await expect(box.getByTestId("backup-key")).toHaveText(/^AGE-SECRET-KEY-PQ-1[A-Z0-9]{58}$/);
  const key = (await box.getByTestId("backup-key").textContent())!;
  const startBackups = box.getByRole("button", { name: "Start the backups" });
  await expect(startBackups).toBeDisabled();
  await box.getByLabel("Paste the key here, to show that it is saved").fill("AGE-SECRET-KEY-PQ-1NOTTHEKEY");
  await expect(box.getByText("That isn't the key above.")).toBeVisible();
  await expect(startBackups).toBeDisabled();
  await box.getByLabel("Paste the key here, to show that it is saved").fill(key);
  // The first key asks for the authenticator's code too, and a wrong one starts nothing.
  await expect(startBackups).toBeDisabled();
  await box.getByLabel("Code from your authenticator app").fill("000000");
  await startBackups.click();
  await expect(box.getByText(/^That code isn't right\./)).toBeVisible();
  await box.getByLabel("Code from your authenticator app").fill(await freshCode(account.key));
  await startBackups.click();
  await expect(box).toBeHidden();
  await expect(page.getByText("No backup yet")).toBeVisible();
  await expect(page.getByText("Backups will be listed here.")).toBeVisible();

  // One press makes a backup, which then stands in the list.
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByText(/^Last good backup: today, \d\d:\d\d$/)).toBeVisible();
  await expect(rows.nth(1)).toContainText("You");
  await expect(rows.nth(1)).toContainText(/\d (KB|MB)/);

  // The stored file is locked: it shows nothing of what it holds. The key opens it, here in the browser, and a wrong key doesn't.
  await rows.nth(1).getByRole("button", { name: /^Download the backup of/ }).click();
  const locked = await bytes((async () => {
    const download = page.waitForEvent("download");
    await box.getByRole("button", { name: "Download the locked file" }).click();
    return download;
  })());
  expect(locked.name).toMatch(/^arkos-backup-\d{8}-\d{6}\.zip\.age$/);
  expect(locked.content.subarray(0, 21).toString()).toBe("age-encryption.org/v1");
  expect(locked.content.includes("ContentPages")).toBe(false);
  const openedZip = box.getByRole("button", { name: "Download the opened zip" });
  await expect(openedZip).toBeDisabled();
  await box.getByLabel("Backup key").fill(`AGE-SECRET-KEY-PQ-1${"Q".repeat(58)}`);
  await openedZip.click();
  await expect(box.getByText("This key doesn't open this backup.")).toBeVisible();
  await box.getByLabel("Backup key").fill(key);
  const zip = await bytes((async () => {
    const download = page.waitForEvent("download");
    await openedZip.click();
    return download;
  })());
  expect(zip.name).toBe(locked.name.replace(/\.age$/, ""));
  expect(zip.content.subarray(0, 2).toString()).toBe("PK");
  expect(zip.content.includes("tables/ContentPages.csv")).toBe(true);
  expect(zip.content.includes("backup.json")).toBe(true);
  // The account and the keys that sign it in are never in a backup.
  expect(zip.content.includes("AspNet")).toBe(false);
  expect(zip.content.includes("DataProtection")).toBe(false);
  await box.getByRole("button", { name: "Close" }).click();
  await expect(box).toBeHidden();

  // The site changes after the backup.
  const before = await contact();
  await page.evaluate(() =>
    fetch("/api/admin/contact", { method: "PUT", headers: { "X-Arkos-Admin": "1", "Content-Type": "application/json" }, body: JSON.stringify({ email: "changed@example.test", linkedIn: null, gitHub: null }) }),
  );
  expect(await contact()).toBe("changed@example.test");

  // A restore needs the key, to open the backup, and the authenticator's code, asked again. A wrong code replaces nothing.
  await rows.nth(1).getByRole("button", { name: /^Restore the backup of/ }).click();
  const replaceContent = box.getByRole("button", { name: "Replace the site's content" });
  await expect(box.getByText("A backup of the site as it is now is made, so this can be taken back.")).toBeVisible();
  await expect(replaceContent).toBeDisabled();
  await box.getByLabel("Code from your authenticator app").fill(codeFor(account.key));
  await expect(replaceContent).toBeDisabled();
  await box.getByLabel("Backup key").fill(key);
  await expect(box.getByText(/^Made on .+ by version .+, with \d+ photos?\./)).toBeVisible({ timeout: 20_000 });
  await box.getByLabel("Code from your authenticator app").fill("000000");
  await replaceContent.click();
  await expect(box.getByText(/^That code isn't right\./)).toBeVisible();
  expect(await contact()).toBe("changed@example.test");
  await box.getByLabel("Code from your authenticator app").fill(await freshCode(account.key));
  await replaceContent.click();
  await expect(box).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "The site's content was replaced with the backup of" })).toBeVisible({ timeout: 30_000 });
  expect(await contact()).toBe(before);
  // The site as it was before the restore is kept too, and the admin is still signed in.
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText("Before a restore");
  await page.reload();
  await expect(rows).toHaveCount(3);

  // A file from the computer: an opened zip needs no key, and anything else is not taken.
  await page.getByRole("button", { name: "Restore from a file" }).click();
  await box.locator("input[type=file]").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a backup") });
  await expect(box.getByRole("alert").filter({ hasText: "This is not a backup file." })).toBeVisible();
  await box.locator("input[type=file]").setInputFiles({ name: zip.name, mimeType: "application/zip", buffer: zip.content });
  await expect(box.getByText("This file is opened already, so it needs no key.")).toBeVisible();
  await expect(box.getByText(/^Made on .+ by version .+, with \d+ photos?\./)).toBeVisible({ timeout: 20_000 });
  await expect(box.getByLabel("Backup key")).toBeHidden();
  await box.getByRole("button", { name: "Cancel" }).click();
  await expect(box).toBeHidden();

  // A phone has a list in place of the table, with the same buttons. A window a little wider scrolls the table sideways.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole("table")).toBeHidden();
  await expect(page.getByRole("list", { name: "Backups, newest first" }).getByRole("button", { name: /^Restore the backup of/ })).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 700, height: 800 });
  const table = page.getByRole("table");
  expect(await table.evaluate((element) => element.parentElement!.scrollWidth > element.parentElement!.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });

  // All of it is in the log, and the key itself never is.
  await page.goto("/admin#logs");
  const log = page.getByRole("table");
  for (const line of ["Backup key changed", "Backup made", "Backup downloaded", "Wrong code for a restore or key change", "Backup made automatically", "Content replaced"]) {
    await expect(log.getByRole("row").filter({ hasText: line }).first()).toBeVisible();
  }
  await expect(log.getByRole("row").filter({ hasText: "Content replaced" })).toContainText(/backup of \d{4}-\d\d-\d\d \d\d:\d\d UTC, version .+, from the list; \d+ log entr(y|ies) added/);
  await expect(log).not.toContainText("AGE-SECRET-KEY");
});
