import { devices, type Cookie } from "@playwright/test";
import { createAccount, signIn, type Account } from "./admin-account";
import { expect, test, type Page } from "./browser";

// These create an account and save a session, so they only ever run against the local test copy of the site.
test.skip(!!process.env.BASE_URL, "never runs against a real site");
// Being turned away is expected here, and browsers log each refusal as an error.
test.use({ allowedErrors: [/status of (401|404|422)/] });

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
async function openAdmin(page: Page, area: string) {
  await page.context().addCookies(session);
  await page.goto(`/admin#${area}`);
  await page.getByRole("button", { name: "Sign out" }).waitFor();
}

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

test("Admin has four pages and opens with Visits; the menu stays in view and folds behind a button in a narrow window", async ({ page }) => {
  await openAdmin(page, "");
  const menu = page.getByRole("navigation", { name: "Admin" });
  await expect(menu.getByRole("link")).toHaveText(["Visits", "Performance", "Logs", "LeetCode"]);
  await expect(menu.getByRole("link", { name: "Visits" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Visits");

  await page.setViewportSize({ width: 1280, height: 400 });
  // The page is short until its counts have arrived.
  await page.getByRole("region", { name: "Page views" }).waitFor();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
  await expect(menu.getByRole("link", { name: "Visits" })).toBeInViewport();
  // The next area starts at its top.
  await menu.getByRole("link", { name: "LeetCode" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: LeetCode");
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await page.setViewportSize({ width: 1000, height: 720 });
  const button = page.getByRole("button", { name: "Menu" });
  await expect(menu).toBeHidden();
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await menu.getByRole("link", { name: "Logs" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Logs");
  await expect(menu).toBeHidden();
});

test("the pages for editing are gone: their old addresses open Visits, and nothing listens behind them", async ({ page }) => {
  for (const area of ["home", "resume", "about", "projects", "changelog", "contact", "trackers", "backups"]) {
    await openAdmin(page, area);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Visits");
  }
  // Signed in, so an address that is there would answer something else.
  const headers = { "X-Arkos-Admin": "1" };
  for (const [method, address] of [["PUT", "content/resume"], ["POST", "content/resume/publish"], ["PUT", "contact"], ["PUT", "text"], ["POST", "photos"], ["PUT", "projects"], ["PUT", "trackers"], ["GET", "backups"], ["POST", "backups/now"], ["POST", "backups/restore"]]) {
    expect((await page.request.fetch(`/api/admin/${address}`, { method, headers, data: {} })).status(), address).toBe(404);
  }
  expect((await page.request.post("/admin/refresh", { headers })).status()).toBe(404);
});

test("LeetCode shows recent solves at first, and everything once there is a session", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const visitor = await (await browser.newContext()).newPage();
  // The first collection starts together with the site.
  await expect(async () => {
    await visitor.goto("/leetcode");
    await expect(visitor.getByRole("img", { name: "3 problems solved: 33% easy, 33% medium, 33% hard" })).toBeVisible({ timeout: 1000 });
    await expect(visitor.getByRole("main").getByText("Showing 2 of 3 so far.")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });

  await openAdmin(page, "leetcode");
  await expect(page.getByRole("region", { name: "Last refresh" }).getByText(/^Updated/)).toBeVisible();
  await page.getByLabel("LEETCODE_SESSION").fill("too short");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("That doesn't look like a LeetCode session.")).toBeVisible();
  await page.getByLabel("LEETCODE_SESSION").fill("made-up-session-for-browser-tests");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("A session is saved.")).toBeVisible();
  await expect(page.getByLabel("LEETCODE_SESSION")).toHaveValue("");
  // It never comes back out, and the button refreshes on the spot.
  expect(await page.evaluate(async () => (await fetch("/api/admin/leetcode", { headers: { "X-Arkos-Admin": "1" } })).text())).not.toContain("made-up-session");
  await page.getByRole("button", { name: "Refresh now" }).click();
  await expect(page.getByRole("region", { name: "Last refresh" }).getByText(/^Updated/)).toBeVisible();
  // As the API answers once the sign-in is over.
  await page.route("**/api/admin/leetcode**", (route) => route.fulfill({ status: 401 }));
  await page.getByRole("button", { name: "Refresh now" }).click();
  await expect(page.getByText("LeetCode's state can't be loaded.")).toBeVisible();
  await page.unrouteAll();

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

  await openAdmin(page, "visits");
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
  // The box above grows when its numbers arrive, and pushes the charts down.
  await expect(row("Website")).toHaveText(/Website\s*412\s*21\s*24/);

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
  await expect(row("Settings saved").last()).toContainText("LeetCode session saved");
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

test("the daily backup is made by itself, and Logs says so on top; one that is missing shows on every page", async ({ page }) => {
  await openAdmin(page, "logs");
  const line = page.getByRole("status", { name: "Backups" });
  await expect(line).toHaveText(/^Last backup: today, \d\d:\d\d\. arkos-\d{4}-\d\d-\d\d-\d{6}\.zip, \d+ KB$/);
  await expect(page.getByRole("table").getByRole("row").filter({ hasText: "Backup made" })).toHaveCount(1);
  const warning = page.getByRole("img", { name: "A backup is missing" });
  await expect(warning).toHaveCount(0);

  // As the API answers when the storage has been away since yesterday.
  const failed = { at: new Date().toISOString(), details: "the backup storage could not be reached" };
  await page.route("**/api/admin/last-backup", (route) => route.fulfill({ json: { made: { at: "2026-12-22T00:00:07Z", details: "arkos-2026-12-22-000007.zip, 25 KB" }, failed, needsLook: true } }));
  await page.goto("/admin#visits");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin: Visits");
  await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Logs" }).getByRole("img", { name: "A backup is missing" })).toBeVisible();
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Logs" }).click();
  await expect(line).toHaveText(/^No backup since 22 Dec 2026, \d\d:\d\d\. The last try failed: the backup storage could not be reached\. It is tried again every hour\.$/);
  // In a narrow window the menu is folded away, so its button warns.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole("button", { name: "Menu" }).getByRole("img", { name: "A backup is missing" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("on a phone every page fits, and the log shows what happened", async ({ browser }) => {
  const phone = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
  await openAdmin(phone, "visits");
  const menu = phone.getByRole("navigation", { name: "Admin" });
  for (const area of ["LeetCode", "Performance", "Logs", "Visits"]) {
    await phone.getByRole("button", { name: "Menu" }).tap();
    await menu.getByRole("link", { name: area }).tap();
    await expect(phone.getByRole("heading", { level: 1 })).toHaveText(`Admin: ${area}`);
    await expect(menu).toBeHidden();
    await phone.waitForLoadState("networkidle");
    expect(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth), area).toBe(0);
  }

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
