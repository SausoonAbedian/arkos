import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { pageOf, type Version } from "@/lib/changelog";
import { ChangelogView } from "./changelog-view";

afterEach(cleanup);

/** Twelve versions: 1.12.0 of March 2027 down to 1.1.0, the last two of 2026. */
const all: Version[] = Array.from({ length: 12 }, (_, i) => ({
  number: `1.${12 - i}.0`,
  date: i < 10 ? `2027-03-${12 - i}`.replace(/-(\d)$/, "-0$1") : "2026-12-19",
  summary: `Version ${12 - i}`,
  changes: [
    ["fixed", `Resume ${12 - i}`, "The golden line follows you."],
    ["new", `Menu ${12 - i}`, "There is one."],
  ],
}));
const headings = (level: number) => screen.getAllByRole("heading", { level }).map((heading) => heading.textContent);
const isOpen = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-expanded") === "true";

test("the first page has the ten newest, under their year, with only the newest open", () => {
  render(<ChangelogView {...pageOf(all, 1)!} />);
  expect(headings(3)).toEqual(["1.12.0", "1.11.0", "1.10.0", "1.9.0", "1.8.0", "1.7.0", "1.6.0", "1.5.0", "1.4.0", "1.3.0"]);
  expect(headings(2)).toEqual(["2027"]);
  expect(screen.getByText("12 March 2027")).toBeTruthy();
  expect(isOpen("Hide 2 changes")).toBe(true);
  expect(screen.getAllByRole("button", { name: "Show 2 changes" })).toHaveLength(9);
  fireEvent.click(screen.getByRole("button", { name: "Hide 2 changes" }));
  expect(screen.queryByRole("button", { name: "Hide 2 changes" })).toBeNull();
  const pages = within(screen.getByRole("navigation", { name: "Pages of versions" }));
  expect(pages.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["1", "/changelog"], ["2", "/changelog?page=2"], ["Older", "/changelog?page=2"]]);
  expect(pages.getByRole("link", { name: "Page 1" }).getAttribute("aria-current")).toBe("page");
});

test("the next page has the rest, all closed, and leads back", () => {
  render(<ChangelogView {...pageOf(all, 2)!} />);
  expect(headings(3)).toEqual(["1.2.0", "1.1.0"]);
  expect(headings(2)).toEqual(["2026"]);
  expect(screen.queryByRole("button", { name: "Hide 2 changes" })).toBeNull();
  expect(screen.getByRole("link", { name: "Newer" }).getAttribute("href")).toBe("/changelog");
});

test("up to ten versions fit on one page, without page numbers", () => {
  render(<ChangelogView {...pageOf(all.slice(0, 10), 1)!} />);
  expect(screen.queryByRole("navigation", { name: "Pages of versions" })).toBeNull();
});
