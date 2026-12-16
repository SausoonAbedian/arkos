import { expect, test as base, type Page } from "@playwright/test";

/** Every test also fails on any browser error, which includes anything the security policy blocks. */
export const test = base.extend<{ page: Page; allowedErrors: RegExp[] }>({
  allowedErrors: [[], { option: true }],
  page: async ({ page, allowedErrors }, provide) => {
    // On a real site, test runs must not show up in its visit counts.
    if (process.env.BASE_URL) await page.route("**/api/visits", (route) => route.fulfill({ json: { country: "ZZ" } }));
    const problems: string[] = [];
    const report = (problem: string) => allowedErrors.some((allowed) => allowed.test(problem)) || problems.push(problem);
    page.on("console", (message) => message.type() === "error" && report(message.text()));
    page.on("pageerror", (error) => report(error.message));
    await provide(page);
    expect(problems).toEqual([]);
  },
});

export { expect, type Page };
