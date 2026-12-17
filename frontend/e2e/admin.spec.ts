import { devices, type Cookie } from "@playwright/test";
import { createAccount, signIn, type Account } from "./admin-account";
import { expect, test, type Page } from "./browser";

// These create an account and change content, so they only ever run against the local test copy of the site.
test.skip(!!process.env.BASE_URL, "never runs against a real site");
// Being turned away is expected here, and browsers log each refusal as an error.
test.use({ allowedErrors: [/status of (401|404|409|413|415|422)/] });

test.describe.configure({ mode: "serial" });

let account: Account;
let session: Cookie[];

test.beforeAll(async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "one account, one run");
  account = await createAccount();
  const context = await browser.newContext();
  await signIn(await context.newPage(), account);
  session = await context.cookies();
  await context.close();
});

/** Signing in again for every test would run into the limit on sign-in attempts. */
async function openAdmin(page: Page) {
  await page.context().addCookies(session);
  await page.goto("/admin");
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

test("search engines are told to stay away from Admin", async ({ page, request }) => {
  await page.goto("/admin");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /admin");
});

test("a resume is built from nested blocks, published, and downloaded", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/resume");
  await expect(visitor.getByRole("main").getByText("This page is being built.")).toBeVisible();

  await openAdmin(page);
  await page.getByLabel("Your name").fill("Ani Petrosyan");
  await page.getByLabel("What you do").fill("Backend engineer");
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
  const preview = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF" }).click();
  expect((await preview).suggestedFilename()).toBe("Ani-Petrosyan-Resume.pdf");

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published. Visitors see it now.")).toBeVisible();

  await visitor.reload();
  await expect(visitor.getByRole("heading", { level: 1, name: "Ani Petrosyan" })).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Warehouse system" })).toBeVisible();
  await expect(visitor.getByRole("listitem").filter({ hasText: /^Cut costs by 40%$/ })).toBeVisible();
  for (const [name, extension, start] of [["PDF", "pdf", "%PDF"], ["Word", "docx", "PK"], ["Markdown", "md", "# Ani Petrosyan"]]) {
    const download = visitor.waitForEvent("download");
    await visitor.getByRole("link", { name }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`Ani-Petrosyan-Resume.${extension}`);
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString("utf8").startsWith(start)).toBe(true);
  }
  expect(await visitor.context().cookies()).toEqual([]);
  await visitor.context().close();
});

test("an uploaded Markdown resume becomes a draft to check, and a downloaded one comes back the same", async ({ page }) => {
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
  // Straight to how it will look, with what was left out.
  await expect(page.getByRole("heading", { name: "Narek Sargsyan" })).toBeVisible();
  await expect(page.getByText("2020 – Present")).toBeVisible();
  await expect(page.getByText("Not copied: “narek@example.com”")).toBeVisible();
  await saved(page);
  await expect(page.getByText("Visitors see an older version")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Back to editing" }).click();
  await expect(blocks.getByRole("button")).toHaveText(before);
  await saved(page);

  // The site's own download has everything the blocks had.
  await page.getByRole("button", { name: "Preview page" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Markdown" }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of await (await download).createReadStream()) chunks.push(chunk as Buffer);
  await page.getByRole("button", { name: "Back to editing" }).click();
  await choose("own.md", Buffer.concat(chunks));
  await page.getByRole("button", { name: "Replace the draft" }).click();
  await expect(page.getByText("Mar 2021 – Present")).toBeVisible();
  await page.getByRole("button", { name: "Back to editing" }).click();
  await expect(blocks.getByRole("button")).toHaveText(before);
  await blocks.getByRole("button", { name: "Example Works" }).click();
  await expect(page.getByLabel("Skills or tags")).toHaveValue("C#, PostgreSQL");
  await expect(page.getByLabel("Text", { exact: true })).toHaveValue("Led payments.\n\n- Cut costs by 40%");
  await saved(page);
});

test("a removed block can be brought back, and blocks can be dragged", async ({ page }) => {
  await openAdmin(page);
  const blocks = page.getByRole("navigation", { name: "Blocks" });
  await blocks.getByRole("button", { name: "Projects" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(blocks.getByRole("button", { name: "Projects" })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(blocks.getByRole("button", { name: "Projects" })).toBeVisible();

  await blocks.getByRole("button", { name: "Skills" }).dragTo(blocks.getByRole("button", { name: "Education" }), { targetPosition: { x: 60, y: 2 } });
  await expect(blocks.getByRole("button")).toHaveText([
    "Top of the page", "Experience", "Example Works", "Warehouse system", "Skills", "Education", "Projects", "Languages",
  ]);
  await saved(page);
});

test("About shows a photo and contact links, and says what to fix before publishing", async ({ page, browser }) => {
  test.setTimeout(60_000);
  await openAdmin(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Contact" }).click();
  await page.getByLabel("Email address").fill("ani@example.test");
  await page.getByLabel("GitHub").fill("github.com/ani");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Use the full address, starting with https://github.com/.")).toBeVisible();
  await page.getByLabel("GitHub").fill("https://github.com/ani");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();

  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "About" }).click();
  await page.getByLabel("Headline", { exact: true }).fill("Software that leads");
  await page.getByRole("button", { name: "Add a section" }).click();
  await page.getByLabel("Title").fill("Who is behind it");
  const chooser = page.getByLabel("Add a photo");
  await chooser.setInputFiles({ name: "note.png", mimeType: "image/png", buffer: Buffer.from("<script>alert(1)</script>") });
  await expect(page.getByText("That file can't be used.")).toBeVisible();
  await chooser.setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(await picture(page, 900, 600)) });
  await expect(page.getByRole("button", { name: "Remove photo" })).toBeVisible();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Describe the photo, for people who can't see it.").first()).toBeVisible();
  await page.getByLabel("What the photo shows").fill("A golden rectangle");
  await saved(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published. Visitors see it now.")).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/about");
  await expect(visitor.getByRole("heading", { level: 1, name: "Software that leads" })).toBeVisible();
  const photo = visitor.getByRole("img", { name: "A golden rectangle" });
  await photo.scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(visitor.getByRole("link", { name: "ani@example.test" })).toHaveAttribute("href", "mailto:ani@example.test");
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
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/leetcode");
  await expect(visitor.getByRole("img", { name: "3 problems solved: 33% easy, 33% medium, 33% hard" })).toBeVisible();
  await expect(visitor.getByRole("main").getByText("Showing 2 of 3 so far.")).toBeVisible();

  await openAdmin(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Trackers" }).click();
  await page.getByLabel("LEETCODE_SESSION").fill("too short");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("That doesn't look like a LeetCode session.")).toBeVisible();
  await page.getByLabel("LEETCODE_SESSION").fill("made-up-session-for-browser-tests");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("A session is saved.")).toBeVisible();
  await expect(page.getByLabel("LEETCODE_SESSION")).toHaveValue("");

  await expect(async () => {
    await visitor.reload();
    await expect(visitor.getByRole("main").getByText("Trapping Rain Water")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await visitor.getByLabel("Search by number or name").fill("146");
  await expect(visitor.getByRole("status").filter({ hasText: "1 of 3 problems" })).toBeVisible();
  await visitor.getByRole("button", { name: "LRU Cache" }).click();
  const history = visitor.getByRole("list", { name: "Submissions to LRU Cache" });
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history).toContainText("Wrong Answer");
  await expect(history).toContainText("C# · 71 ms · 44 MB");
  await visitor.getByLabel("Search by number or name").fill("");
  await visitor.getByRole("button", { name: "Hard", exact: true }).click();
  await expect(visitor.getByRole("button", { name: "Trapping Rain Water" })).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Two Sum" })).toBeHidden();
  expect(await visitor.context().cookies()).toEqual([]);
  await visitor.context().close();
});

test("visits and downloads are counted, and can be exported", async ({ page, browser }) => {
  const visitor = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
  await visitor.goto("/projects");
  await visitor.getByRole("button", { name: "Menu" }).click();
  await visitor.getByRole("navigation").getByRole("link", { name: "Resume" }).click();
  await expect(visitor.getByRole("link", { name: "Markdown" })).toBeVisible();
  const download = visitor.waitForEvent("download");
  await visitor.getByRole("link", { name: "Markdown" }).click();
  await download;
  expect(await visitor.context().cookies()).toEqual([]);
  await visitor.context().close();

  await openAdmin(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Visits" }).click();
  const row = (table: string, name: string) => page.getByRole("table", { name: table }).getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
  await expect(row("Pages", "Projects")).toBeVisible();
  await expect(row("Countries", "Armenia")).toBeVisible();
  await expect(row("Devices", "Phone")).toBeVisible();
  await expect(row("Resume downloads", "Markdown")).toBeVisible();

  const csv = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download as CSV" }).click();
  expect((await csv).suggestedFilename()).toMatch(/^arkos-visits-.*\.csv$/);
});

test("the top of the homepage is changed in Admin", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await openAdmin(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Homepage" }).click();
  await expect(page.getByLabel("Headline", { exact: true })).toHaveValue("Built to lead");
  await page.getByLabel("Headline", { exact: true }).fill("Test headline");
  await expect(page.getByText("show “Arkos: Test headline”")).toBeVisible();
  await page.getByRole("checkbox", { name: "Show the subheadline" }).uncheck();
  await page.getByRole("checkbox", { name: "Show the main button" }).check();
  await page.getByLabel("Words on the button").fill("Further down");
  await page.getByLabel("Leads to").selectOption({ label: "See for yourself" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();

  const context = await browser.newContext();
  const visitor = await context.newPage();
  const main = visitor.getByRole("main");
  // The very next visit has it, without waiting for the page that was kept.
  await visitor.goto("/");
  await expect(visitor).toHaveTitle("Arkos: Test headline");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Test headline");
  await expect(main.getByText("Arkos is where Sausoon Abedian")).toHaveCount(0);
  await expect(main.getByRole("link", { name: "About Arkos" })).toHaveCount(0);
  await visitor.keyboard.press("Escape");
  // Clear of the footer, which stays in view.
  const room = async () => {
    const [button, footer] = [await main.getByRole("link", { name: "Further down" }).boundingBox(), await visitor.getByRole("contentinfo").boundingBox()];
    return footer!.y - (button!.y + button!.height);
  };
  await expect.poll(room).toBeGreaterThanOrEqual(10);
  await main.getByRole("link", { name: "Further down" }).click();
  await expect(visitor).toHaveURL(/\/#explore$/);
  await expect(main.getByRole("heading", { name: "See for yourself" })).toBeInViewport();
  await context.close();

  // Back as it was, after a reload shows what was saved.
  await page.reload();
  await expect(page.getByLabel("Leads to")).toHaveValue("explore");
  await page.getByLabel("Headline", { exact: true }).fill("");
  await page.getByLabel("Words on the button").fill("");
  await page.getByLabel("Leads to").selectOption({ label: "Projects" });
  await page.getByRole("checkbox", { name: "Show the subheadline" }).check();
  await page.getByRole("checkbox", { name: "Show the main button" }).uncheck();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();
  await expect(page.getByLabel("Headline", { exact: true })).toHaveValue("Built to lead");
});

test("the rest of the homepage and the description are changed in Admin, and emptying brings the original back", async ({ page, browser }) => {
  await openAdmin(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Homepage" }).click();
  const fields = [
    { label: "Text of point 2", text: "Changed point." },
    { label: "Line beside LeetCode", text: "Changed line." },
    { label: "Description of the site", text: "Changed description." },
  ];
  const save = async () => {
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();
  };
  for (const { label, text } of fields) await page.getByLabel(label, { exact: true }).fill(text);
  await save();

  const context = await browser.newContext();
  const visitor = await context.newPage();
  const main = visitor.getByRole("main");
  await visitor.goto("/");
  await expect(main.getByText("Changed point.")).toBeAttached();
  await expect(main.getByText("Changed line.")).toBeAttached();
  await expect(visitor.locator('meta[name="description"]')).toHaveAttribute("content", "Changed description.");

  for (const { label } of fields) await page.getByLabel(label, { exact: true }).fill("");
  await save();
  await expect(page.getByLabel("Line beside LeetCode", { exact: true })).toHaveValue("Every problem solved, and how hard it was.");
  await visitor.reload();
  await expect(main.getByText("Every problem solved, and how hard it was.")).toBeAttached();
  await context.close();
});

test("the cards of the homepage are named in Admin, and an empty name follows the card's title", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "phones have no dots");
  await openAdmin(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Homepage" }).click();
  const save = async () => {
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved. Visitors see it now.")).toBeVisible();
  };
  await page.getByLabel("Second card", { exact: true }).fill("Our standard");
  await page.getByLabel("Title of the page list", { exact: true }).fill("Look around");
  await expect(page.getByLabel("Third card", { exact: true })).toHaveAttribute("placeholder", "Look around");
  await save();

  const context = await browser.newContext();
  const visitor = await context.newPage();
  const dots = visitor.getByRole("navigation", { name: "On this page" }).getByRole("link");
  await visitor.goto("/");
  await expect(dots).toHaveText(["Built to lead", "Our standard", "Look around"]);

  await page.getByLabel("Second card", { exact: true }).fill("");
  await page.getByLabel("Title of the page list", { exact: true }).fill("");
  await save();
  await visitor.reload();
  await expect(dots).toHaveText(["Built to lead", "What Arkos is", "See for yourself"]);
  await context.close();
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

test("two windows can't overwrite each other", async ({ page, context }) => {
  await openAdmin(page);
  const other = await context.newPage();
  await other.goto("/admin");
  await other.getByLabel("What you do").fill("Changed in the other window");
  await saved(other);
  await page.getByLabel("What you do").fill("Changed here");
  await expect(page.getByText("this page was changed in another window")).toBeVisible();
  await page.getByRole("button", { name: "Load the newer version" }).click();
  await expect(page.getByLabel("What you do")).toHaveValue("Changed in the other window");
});
