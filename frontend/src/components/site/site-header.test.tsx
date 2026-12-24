import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { SiteHeader } from "./site-header";

const path = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

afterEach(cleanup);

test("marks the page you are on", () => {
  path.current = "/resume";
  render(<SiteHeader />);
  expect(screen.getByRole("link", { name: "Resume" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "Projects" }).getAttribute("aria-current")).toBeNull();
});

test("the phone menu opens, and closes with Escape", () => {
  render(<SiteHeader />);
  const button = screen.getByRole("button", { name: "Menu" });
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  fireEvent.keyDown(button, { key: "Escape" });
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

test("the menu has every page, after the logo", () => {
  render(<SiteHeader />);
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["", "Resume", "Projects", "LeetCode", "Changelog"]);
});
