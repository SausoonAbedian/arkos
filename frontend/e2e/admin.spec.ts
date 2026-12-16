import { createAccount, signIn, type Account } from "./admin-account";
import { expect, test } from "./browser";

// These create an account and change content, so they only ever run against the local test copy of the site.
test.skip(!!process.env.BASE_URL, "never runs against a real site");
// Being turned away is expected here, and browsers log each refusal as an error.
test.use({ allowedErrors: [/status of 401/] });

test.describe.configure({ mode: "serial" });

let account: Account;

test.beforeAll(async ({}, info) => {
  test.skip(info.project.name !== "desktop", "one account, one run");
  account = await createAccount();
});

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
