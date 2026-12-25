import { readFileSync } from "node:fs";
import { CHANGELOG } from "../src/content/changelog";
import { site } from "../src/content/site";
import { everyWhile } from "../src/lib/tracked";
import { expect, test, type Page } from "./browser";

/** The one at the top. The cards may show photos of it too. */
const theCrest = (page: Page) => page.locator("main > section").first().getByRole("img", { name: /Arkos crest/ });

const intro = (page: Page) => page.evaluate(() => document.documentElement?.dataset.intro);

test("the homepage shows the brand, and a card for everything there is to see", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 10_000 });
  await expect(theCrest(page)).toBeAttached();
  expect(await page.locator("main > section").evaluateAll((cards) => cards.slice(1).map(({ id }) => id))).toEqual(["about", "projects", "leetcode", "changelog"]);
});

test("the homepage and the footer say what the code says", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(`Arkos: ${site.headline}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(site.headline);
  await expect(page.getByRole("main").getByText(site.subheadline, { exact: true })).toBeAttached();
  const about = page.locator("#about");
  const { arkos, person, left, right } = site.about;
  await expect(about.getByRole("heading", { level: 2 })).toHaveText([arkos.title, person.title, left.title, right.title]);
  for (const text of [arkos.role, arkos.text, person.role, person.text, left.text, right.text]) await expect(about.getByText(text, { exact: true })).toBeAttached();
  // The ways to get in touch are icons in the footer, on every page. Email opens the mail program, the others a new tab.
  for (const path of ["/", "/projects", "/changelog"]) {
    await page.goto(path);
    const links = page.getByRole("contentinfo").getByRole("list", { name: "Get in touch" }).getByRole("link");
    expect(await links.evaluateAll((all) => all.map((link) => [link.ariaLabel, link.getAttribute("href"), link.getAttribute("target")]))).toEqual([
      ["Email", `mailto:${site.contact.email}`, null],
      ["LinkedIn", site.contact.linkedIn, "_blank"],
      ["GitHub", site.contact.gitHub, "_blank"],
    ]);
  }
});

test("the resume shows what is written in the code, and comes as two PDFs", async ({ page, request }) => {
  const resume = (await (await request.get("/api/resume")).json()) as { name: string; details: string; sections: { title: string; entries: { title: string }[] }[] };
  await page.goto("/resume");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(resume.name);
  await expect(page.getByRole("main").getByText(resume.details, { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(resume.sections.map(({ title }) => title));
  await expect(page.getByRole("main").getByRole("heading", { level: 3 })).toHaveText(resume.sections.flatMap(({ entries }) => entries.map(({ title }) => title)));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const downloads = page.getByRole("list", { name: "Download the resume" }).getByRole("link");
  await expect(downloads).toHaveCount(2);
  const files = `${resume.name.replaceAll(" ", "-")}-Resume`;
  for (const [name, fileName] of [["Designed PDF", `${files}-Designed.pdf`], ["Plain PDF", `${files}.pdf`]]) {
    const download = page.waitForEvent("download");
    await downloads.filter({ hasText: name }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(fileName);
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString("latin1").startsWith("%PDF")).toBe(true);
  }
});

test("projects come from GitHub in the order of the settings, with their languages", async ({ page }) => {
  test.skip(!!process.env.BASE_URL, "a real site has the real GitHub's numbers");
  const { GitHubUser, IntervalMinutes, Projects } = JSON.parse(readFileSync("../backend/src/Arkos.Api/appsettings.json", "utf8")).Trackers as { GitHubUser: string; IntervalMinutes: number; Projects: string[] };
  await page.goto("/");
  await expect(page.locator("#projects").getByRole("heading", { level: 3 })).toHaveText(Projects.slice(0, 3));
  await page.goto("/projects");
  // The made-up GitHub has one more, which the settings don't name.
  await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(Projects);
  await expect(page.getByRole("main").getByText("C# 90%")).toHaveCount(Projects.length);
  await expect(page.getByRole("main").getByText(/^Updated /)).toContainText(`Checked ${everyWhile(IntervalMinutes)}.`);
  for (const name of Projects) await expect(page.getByRole("link", { name: `View the code: ${name}`, exact: true })).toHaveAttribute("href", `https://github.com/${GitHubUser}/${name}`);
});

test("the cards lead to the pages that have everything", async ({ page }) => {
  await page.goto("/");
  const project = (await page.locator("#projects li h3").last().textContent())!;
  for (const [link, title] of [["More about me in my resume", "Resume · Arkos"], ["See all projects", "Projects · Arkos"], ["See every problem", "LeetCode · Arkos"], ["All changes", "Changelog · Arkos"]]) {
    await page.goto("/");
    await page.getByRole("main").getByRole("link", { name: link }).click();
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  // One project leads to its own place on the page.
  await page.goto("/");
  await page.locator("#projects li a").last().click();
  await expect(page).toHaveTitle("Projects · Arkos");
  await expect(page.getByRole("heading", { level: 2, name: project, exact: true })).toBeInViewport();
});

test("every page in the menu opens", async ({ page, isMobile }) => {
  for (const name of ["Resume", "Projects", "LeetCode", "Changelog"]) {
    await page.goto("/projects");
    if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("navigation").getByRole("link")).toHaveText(["Resume", "Projects", "LeetCode", "Changelog"]);
    await page.getByRole("navigation").getByRole("link", { name }).click();
    await expect(page).toHaveTitle(`${name} · Arkos`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("the homepage has the newest version of the changelog, with its first four changes", async ({ page }) => {
  const [{ number, summary, changes }] = CHANGELOG;
  await page.goto("/");
  const card = page.locator("#changelog");
  await expect(card.getByRole("heading", { level: 3 })).toHaveText([number]);
  await expect(card.getByText(summary, { exact: true })).toBeAttached();
  await expect(card.getByRole("heading", { level: 4 })).toHaveText(changes.slice(0, 4).map(([, about]) => about));
  const more = card.getByRole("link", { name: /^and \d+ more$/ });
  await expect(more).toHaveText(changes.length > 4 ? [`and ${changes.length - 4} more`] : []);
  if (changes.length > 4) {
    await more.click();
    await expect(page).toHaveURL("/changelog");
  }
});

test("the changelog has every version, fits a phone and a computer, and its golden line fills at the very end of the page", async ({ page }) => {
  await page.goto("/changelog");
  // The page has its content before anything is measured.
  const shown = CHANGELOG.slice(0, 10);
  await expect(page.getByRole("main").getByRole("heading", { level: 3 })).toHaveText(shown.map(({ number }) => number));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const filled = () => page.locator("main .circuit-rail").last().evaluate((rail) => getComputedStyle(rail, "::after").scale);
  expect(await filled()).not.toBe("1");
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect.poll(filled).toBe("1");
  await expect(page.getByRole("contentinfo")).toBeInViewport({ ratio: 0.95 });
  // Only the newest is open. An older one opens on request.
  const changes = page.getByRole("main").getByRole("heading", { level: 4 }).filter({ visible: true });
  await expect(changes).toHaveText(shown[0].changes.map(([, about]) => about));
  await page.getByRole("button", { name: /^Show \d+ changes?$/ }).last().click();
  await expect(changes).toHaveText([...shown[0].changes, ...shown.at(-1)!.changes].map(([, about]) => about));
});

test("the old address of About leads to its card", async ({ page }) => {
  await page.goto("/about");
  await expect(page.locator("#about").getByRole("heading", { level: 2 }).first()).toBeInViewport();
  // With the card in it, a refresh would go there instead of playing the opening.
  await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/");
});

test("on phones, About's crest stands between Arkos and the person", async ({ page, isMobile }) => {
  test.skip(!isMobile, "for phones");
  // Without the parts moving as they come into view.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const middle = (selector: string) =>
    page.locator(`#about ${selector}`).evaluate((part) => {
      const { top, height } = part.getBoundingClientRect();
      return top + height / 2;
    });
  const [arkos, crest, person] = [await middle('[data-main][data-side="left"]'), await middle(".about-crest"), await middle('[data-main][data-side="right"]')];
  expect(arkos).toBeLessThan(crest);
  expect(crest).toBeLessThan(person);
});

test.describe("addresses that don't exist", () => {
  test.use({ allowedErrors: [/status of 404/] });
  test("a page of the changelog past the last one, or one that isn't a number, leads nowhere", async ({ page }) => {
    for (const number of [Math.ceil(CHANGELOG.length / 10) + 1, 0, "two"]) {
      await page.goto(`/changelog?page=${number}`);
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("There's nothing here");
    }
  });

  test("get the site's own page, and say so to search engines", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("There's nothing here");
    await page.getByRole("link", { name: "Go to the homepage" }).click();
    await expect(page).toHaveTitle(/^Arkos: ./);
  });
});

test("the header and the footer stay in view while scrolling", async ({ page }) => {
  for (const path of ["/", "/projects"]) {
    await page.goto(path);
    await page.keyboard.press("Escape");
    for (const top of [0, 500, 100_000]) {
      await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), top);
      await expect(page.getByRole("banner")).toBeInViewport({ ratio: 0.95 });
      await expect(page.getByRole("contentinfo")).toBeInViewport({ ratio: 0.95 });
    }
    await expect(page.getByText("GeoLite Data created by MaxMind")).toBeInViewport({ ratio: 0.95 });
  }
  // It must not cover the last line under the crest.
  await page.goto("/");
  await page.keyboard.press("Escape");
  const room = async () => {
    const [line, footer] = [await page.locator("main section > .after-impact").last().boundingBox(), await page.getByRole("contentinfo").boundingBox()];
    return footer!.y - (line!.y + line!.height);
  };
  // It slides into place when the opening ends.
  await expect.poll(room).toBeGreaterThanOrEqual(10);
});

/** How much of each card's circuits is drawn: 0 when they are out. */
const drawnCircuits = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLCanvasElement>("canvas.card-circuits")].map((canvas) => {
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      let drawn = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) drawn++;
      return drawn;
    }),
  );

test.describe("the homepage card by card", () => {
  const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));

  /** Which card fills the room between the header and the footer, or -1 while the page is between two. */
  const cardInView = (page: Page) =>
    page.evaluate(() => {
      const top = document.querySelector("header")!.getBoundingClientRect().bottom;
      const bottom = document.querySelector("footer")!.getBoundingClientRect().top;
      return [...document.querySelectorAll("main > section")].findIndex((card, i) => {
        const box = card.getBoundingClientRect();
        // The first one also runs behind both bars.
        return i === 0 ? Math.abs(box.top) <= 1 : Math.abs(box.top - top) <= 1 && box.bottom <= bottom + 1;
      });
    });

  for (const [width, height] of [[1920, 950], [1366, 650], [820, 1180]]) {
    test(`one turn of the wheel moves one whole card at ${width} by ${height}`, async ({ page, isMobile }) => {
      test.skip(isMobile, "phones scroll normally");
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await page.keyboard.press("Escape");
      await page.mouse.move(width / 2, height / 2);
      // The first turns may come before the page's code has loaded. Until then they change nothing. Once the page has
      // left the top, a turn has been taken: on a busy machine the glide can outlast the wait, and another turn then
      // would move one card too far.
      await expect(async () => {
        if ((await page.evaluate(() => scrollY)) === 0) await page.mouse.wheel(0, 100);
        await expect.poll(() => cardInView(page), { timeout: 2000 }).toBe(1);
      }).toPass();
      for (const [turn, card] of [[100, 2], [100, 3], [100, 4], [100, 4], [-100, 3], [-100, 2], [-100, 1], [-100, 0]]) {
        // Two turns right after each other would count as one.
        await page.waitForTimeout(800);
        await page.mouse.wheel(0, turn);
        await page.waitForTimeout(800);
        await expect.poll(() => cardInView(page)).toBe(card);
        // Everything in the card has finished coming in, and the card itself isn't fading away.
        const section = page.locator("main > section").nth(card);
        await expect(section).toHaveCSS("opacity", "1");
        for (const part of await section.locator(".rise-on-scroll").all()) await expect(part).toHaveCSS("opacity", "1");
        for (const ring of await section.locator(".build-ring").all()) await expect(ring).toHaveCSS("stroke-dashoffset", "0px");
        // Only the card in view has its circuits charged. The first one has the crest's.
        await expect.poll(async () => (await drawnCircuits(page)).map((drawn) => drawn > 0)).toEqual([1, 2, 3, 4].map((other) => other === card));
      }
    });
  }

  test("a long swipe counts once, and the arrow keys move one card", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones scroll normally");
    await page.goto("/", { waitUntil: "networkidle" });
    await page.keyboard.press("Escape");
    // The swipe is sent from inside the page. Sent step by step from here, a busy machine stretches the pauses between
    // its steps until they count as separate swipes.
    await page.evaluate(async () => {
      for (let step = 0; step < 60; step++) {
        dispatchEvent(new WheelEvent("wheel", { deltaY: Math.max(1, Math.round(90 * Math.exp(-step / 12))), bubbles: true, cancelable: true }));
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
    });
    await page.waitForTimeout(800);
    expect(await cardInView(page)).toBe(1);
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => cardInView(page)).toBe(2);
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => cardInView(page)).toBe(1);
  });

  test("the dots name the card in view, open up when pointed at, and lead to every card", async ({ page, isMobile }) => {
    // Five cards at four widths take their time.
    test.setTimeout(60_000);
    const dots = page.getByRole("navigation", { name: "On this page" });
    await page.goto("/", { waitUntil: "networkidle" });
    if (isMobile) return expect(dots).toBeHidden();
    await page.keyboard.press("Escape");
    // The scrollbar can't be seen, but its room is kept, so the header and the footer sit where they do on other pages.
    const scrollbar = await page.evaluate(() => [getComputedStyle(document.documentElement).scrollbarGutter, getComputedStyle(document.documentElement).scrollbarColor]);
    expect(scrollbar).toEqual(["stable", "rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)"]);
    const names = ["Top of the page", "About", "Projects", "LeetCode", "Changelog"];
    await expect(dots.getByRole("link")).toHaveText(names);
    const width = async (card: number) => (await dots.getByRole("link").nth(card).boundingBox())!.width;
    for (const card of [2, 0, 4, 3, 1]) {
      const dot = dots.getByRole("link").nth(card);
      const closed = await width(card);
      expect(closed).toBeLessThan(40);
      await dot.hover();
      await expect.poll(() => width(card)).toBeGreaterThan(closed + 40);
      await dot.click();
      await expect.poll(() => cardInView(page)).toBe(card);
      await expect(dots.locator("[aria-current]")).toHaveText(names[card]);
      await page.mouse.move(400, 400);
      // Only the card in view keeps its name open.
      for (const other of [0, 1, 2, 3, 4].filter((other) => other !== card)) await expect.poll(() => width(other)).toBe(closed);
      expect(await width(card)).toBeGreaterThan(closed + 40);
    }
    for (const size of [1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width: size, height: 720 });
      for (const [card, content] of [[1, "#about .about-plates"], [2, "#projects ul"], [3, "#leetcode ul"], [4, "#changelog ul"]] as const) {
        await dots.getByRole("link").nth(card).click();
        await expect.poll(() => cardInView(page)).toBe(card);
        await expect.poll(() => width(card)).toBeGreaterThan(70);
        await page.waitForTimeout(400);
        const beside = (await page.locator(content).boundingBox())!;
        expect((await dots.getByRole("link").nth(card).boundingBox())!.x).toBeGreaterThanOrEqual(beside.x + beside.width);
      }
    }
    // A refresh should still play the opening, which an address with a card in it would prevent.
    expect(new URL(page.url()).hash).toBe("");
  });

  test("the logo leads back to the top, and links in the header and the footer don't move the page", async ({ page, isMobile }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.keyboard.press("Escape");
    const logo = page.getByRole("link", { name: "Arkos, home" });
    if (isMobile) {
      await page.evaluate(() => scrollTo({ top: 900, behavior: "instant" }));
      await logo.click();
      return expect.poll(() => scrolled(page)).toBe(0);
    }
    for (const card of [3, 1]) {
      await page.getByRole("navigation", { name: "On this page" }).getByRole("link").nth(card).click();
      await expect.poll(() => cardInView(page)).toBe(card);
      for (const link of [page.getByRole("banner").getByRole("link", { name: "Projects" }), ...(await page.getByRole("contentinfo").getByRole("link").all())]) {
        await link.focus();
        await page.waitForTimeout(600);
        expect(await cardInView(page)).toBe(card);
      }
      await logo.click();
      await expect.poll(() => cardInView(page)).toBe(0);
      await page.waitForTimeout(600);
      expect(await cardInView(page)).toBe(0);
    }
  });

  test("a card with a long text scrolls to its end before the next one comes", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones scroll normally");
    await page.setViewportSize({ width: 1440, height: 780 });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.keyboard.press("Escape");
    await page.locator("#about h2").first().evaluate((text) => (text.style.paddingBottom = "800px"));
    const stops: number[] = [];
    for (let turn = 0; turn < 15; turn++) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(800);
      stops.push(await scrolled(page));
      if ((await cardInView(page)) === 2) break;
    }
    const start = 780 - 65;
    expect(stops.slice(0, 2)).toEqual([start, start + 100]);
    expect(await cardInView(page)).toBe(2);
    // The stop before the next card was the end of the long one.
    const end = await page.locator("#about").evaluate((card) => card.getBoundingClientRect().bottom + scrollY - document.querySelector("footer")!.getBoundingClientRect().top);
    expect(Math.abs(stops.at(-2)! - end)).toBeLessThanOrEqual(1);
  });

  test("other pages, and visitors who turn animations off, scroll normally", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones scroll normally anyway");
    await page.setViewportSize({ width: 1280, height: 600 });
    const snaps = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollSnapType);
    await page.goto("/");
    await expect.poll(snaps).toBe("y mandatory");
    await page.getByRole("banner").getByRole("link", { name: "Projects" }).click();
    await expect(page).toHaveTitle("Projects · Arkos");
    await expect.poll(snaps).toBe("none");
    await page.goBack();
    await expect.poll(snaps).toBe("y mandatory");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "networkidle" });
    expect(await snaps()).toBe("none");
    await page.mouse.wheel(0, 100);
    await expect.poll(() => scrolled(page)).toBe(100);
    // Their circuits are simply there, and nothing runs through them.
    const before = await drawnCircuits(page);
    expect(Math.min(...before)).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect(await drawnCircuits(page)).toEqual(before);
  });

  test("phones scroll normally", async ({ page, isMobile }) => {
    test.skip(!isMobile, "for phones");
    await page.goto("/");
    // The opening keeps the page at the top while it loads, until a finger touches it.
    await page.touchscreen.tap(200, 300);
    await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
    await page.waitForTimeout(500);
    expect(await scrolled(page)).toBe(300);
    for (const [i, id] of ["about", "projects", "leetcode"].entries()) {
      await page.locator(`#${id}`).evaluate((card) => card.scrollIntoView({ behavior: "instant" }));
      await expect.poll(async () => (await drawnCircuits(page))[i]).toBeGreaterThan(0);
    }
  });
});

test("the page never scrolls sideways", async ({ page }) => {
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("nothing about the visit is stored on the device", async ({ page, context }) => {
  for (const path of ["/", "/projects", "/resume", "/privacy"]) {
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
  test("can be skipped, which shows the page at once", async ({ page }) => {
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/", { waitUntil: "commit" });
    await expect.poll(() => intro(page)).toBe("play");
    await page.getByRole("button", { name: "Skip intro" }).click();
    expect(await intro(page)).toBe("done");
    await expect(page.getByRole("button", { name: "Skip intro" })).toBeHidden();
    await expect(page.getByRole("banner")).toHaveCSS("opacity", "1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1");
  });

  test("ends at the first turn of the wheel, without leaving the crest", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones have no wheel");
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/");
    expect(await intro(page)).toBe("play");
    await page.mouse.wheel(0, 100);
    await expect.poll(() => intro(page)).toBe("done");
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test("never hides the page for long, even if it can't load", async ({ page }) => {
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/", { waitUntil: "commit" });
    await expect.poll(() => intro(page)).toBe("play");
    await expect.poll(() => intro(page), { timeout: 10_000 }).toBe("done");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1");
  });

  test("the 3D scene loads and draws, or gives way on a slow machine, without errors", async ({ page }) => {
    // Drawing 3D without a graphics card takes a while to get going.
    test.setTimeout(120_000);
    await pretendGraphicsCard(page, { hold: false });
    const board = page.waitForResponse("**/crest-board.svg", { timeout: 60_000 });
    await page.goto("/", { waitUntil: "commit" });
    expect((await board).ok()).toBe(true);
    await expect.poll(() => intro(page), { timeout: 90_000 }).toBe("done");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1", { timeout: 20_000 });
  });

  test("a device without a graphics card gets the still crest at once", async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await page.goto("/");
    const hasCard = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true }));
    test.skip(hasCard, "this machine has one");
    await expect.poll(() => intro(page), { timeout: 3000 }).toBe("done");
    expect(requests.some((url) => url.includes("crest-board"))).toBe(false);
  });

  test("plays again on every refresh, from the top of the page", async ({ page }) => {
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

  test("plays on a refresh after arriving at a card", async ({ page }) => {
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/about");
    await expect(page.locator("#about").getByRole("heading", { level: 2 }).first()).toBeInViewport();
    await expect.poll(() => new URL(page.url()).hash).toBe("");
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await intro(page)).toBe("play");
  });

  test("doesn't play when moving between pages, or on back and forward", async ({ page }) => {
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

  test("ends at the first swipe, which also scrolls", async ({ page, isMobile }) => {
    test.skip(!isMobile, "for phones");
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/");
    expect(await intro(page)).toBe("play");
    const finger = await page.context().newCDPSession(page);
    const touch = (type: string, y?: number) => finger.send("Input.dispatchTouchEvent", { type: type as "touchMove", touchPoints: y === undefined ? [] : [{ x: 200, y }] });
    await touch("touchStart", 600);
    for (let y = 580; y >= 300; y -= 20) await touch("touchMove", y);
    await touch("touchEnd");
    await expect.poll(() => intro(page)).toBe("done");
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  });

  for (const connection of [{ saveData: true, effectiveType: "4g" }, { saveData: false, effectiveType: "3g" }]) {
    test(`phones on ${connection.saveData ? "data saver" : "a slow connection"} get the still crest and never download the 3D code`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "for phones");
      await page.addInitScript((value) => Object.defineProperty(navigator, "connection", { value }), connection);
      await pretendGraphicsCard(page, { hold: false });
      await expectStill(page);
    });
  }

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
  await expect(theCrest(page)).toBeVisible();
  // The live scene always loads the crest's circuit board first.
  expect(requests.some((url) => url.includes("crest-board"))).toBe(false);
}

/** The short notice about counting visits, in the corner over the footer. */
const notice = (page: Page) => page.getByRole("complementary", { name: "Privacy notice" });

test.describe("the privacy notice", () => {
  test("comes only after the crest's opening, also after a refresh", async ({ page }) => {
    test.setTimeout(60_000);
    await pretendGraphicsCard(page, { hold: true });
    await page.goto("/", { waitUntil: "commit" });
    for (const again of [false, true]) {
      if (again) await page.reload({ waitUntil: "commit" });
      await expect.poll(() => intro(page)).toBe("play");
      // Longer than the notice waits on a page without an opening.
      await page.waitForTimeout(2000);
      expect(await intro(page)).toBe("play");
      await expect(notice(page)).toHaveCount(0);
      await page.getByRole("button", { name: "Skip intro" }).click();
      // The page comes first, and the crest settles.
      await page.waitForTimeout(1200);
      await expect(notice(page)).toHaveCount(0);
      await expect(notice(page)).toBeVisible();
      await expect(notice(page)).toContainText("Who you are and exactly where you are is never saved.");
    }
  });

  test("comes on other pages and for visitors who turn animations off", async ({ page }) => {
    await page.goto("/leetcode");
    await expect(notice(page)).toBeVisible();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    expect(await intro(page)).toBeUndefined();
    await expect(notice(page)).toBeVisible();
    // It stays clear of the header and never makes the page scroll sideways.
    const [box, header] = [(await notice(page).boundingBox())!, (await page.getByRole("banner").boundingBox())!];
    expect(box.y).toBeGreaterThan(header.y + header.height);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test("stays closed between pages, comes back after a refresh, and stores nothing", async ({ page, context }) => {
    await page.goto("/projects");
    await notice(page).getByRole("button", { name: "Got it" }).click();
    await expect(notice(page)).toHaveCount(0);
    // To another page of the site, without loading it anew.
    await page.getByRole("link", { name: "Arkos, home" }).click();
    await expect(page.getByRole("main").getByRole("img", { name: /Arkos crest/ }).first()).toBeAttached();
    await page.waitForTimeout(2500);
    await expect(notice(page)).toHaveCount(0);
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    await page.reload();
    await page.keyboard.press("Escape");
    await expect(notice(page)).toBeVisible();
    // Escape closes it too.
    await page.keyboard.press("Escape");
    await expect(notice(page)).toHaveCount(0);
  });

  test("leads to the privacy page, which never shows it", async ({ page }) => {
    await page.goto("/resume");
    await notice(page).getByRole("link", { name: "How we handle privacy" }).click();
    await expect(page).toHaveTitle("Privacy · Arkos");
    await expect(notice(page)).toHaveCount(0);
    await page.getByRole("link", { name: "Arkos, home" }).click();
    await expect(page.getByRole("main").getByRole("img", { name: /Arkos crest/ }).first()).toBeAttached();
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(notice(page)).toHaveCount(0);
  });
});

test("the footer leads to the privacy page, which fits a phone and a computer and fills its golden line at the very end", async ({ page }) => {
  await page.goto("/projects");
  const footer = (await page.getByRole("contentinfo").boundingBox())!;
  // On a phone the notice lies over the footer until it is closed.
  await notice(page).getByRole("button", { name: "Got it" }).click();
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveTitle("Privacy · Arkos");
  // The page has its content before anything is measured.
  await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(["What we count", "What we don't save", "On your device", "Questions"]);
  // Where the footer stays in view it is as high as on the page before, and no menu entry leads here.
  const here = (await page.getByRole("contentinfo").boundingBox())!;
  expect(here.height).toBe(footer.height);
  await expect(page.getByRole("banner").getByRole("link", { name: "Privacy" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // The address is big enough for a finger.
  const mail = (await page.getByRole("main").getByRole("link").boundingBox())!;
  expect(mail.height).toBeGreaterThanOrEqual(40);
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect.poll(() => page.locator("main .circuit-rail").evaluate((rail) => getComputedStyle(rail, "::after").scale)).toBe("1");
  await expect(page.getByRole("contentinfo")).toBeInViewport({ ratio: 0.95 });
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
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["content-security-policy"]).not.toContain("unsafe-eval");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("pages and the API tell browsers to stay on https, for as long as the site's settings say", async ({ request }) => {
  // compose.test.yaml sets one day. A browser takes no notice of it over plain http, as here.
  for (const address of ["/", "/resume", "/api/status"]) {
    expect((await request.get(address)).headers()["strict-transport-security"]).toBe("max-age=86400");
  }
});
