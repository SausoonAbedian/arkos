import { expect, test as base, type Page } from "@playwright/test";

/** Every test also fails on any browser error, which includes anything the security policy blocks. */
export const test = base.extend<{ page: Page; allowedErrors: RegExp[] }>({
  allowedErrors: [[], { option: true }],
  page: async ({ page, allowedErrors }, provide) => {
    const problems: string[] = [];
    const report = (problem: string) => allowedErrors.some((allowed) => allowed.test(problem)) || problems.push(problem);
    page.on("console", (message) => message.type() === "error" && report(message.text()));
    page.on("pageerror", (error) => report(error.message));
    await provide(page);
    expect(problems).toEqual([]);
  },
});

export { expect, type Page };
