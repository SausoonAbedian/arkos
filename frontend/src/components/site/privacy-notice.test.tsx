import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AFTER_INTRO_MS, PrivacyNotice, WITHOUT_INTRO_MS } from "./privacy-notice";

const path = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

const root = document.documentElement;
const notice = () => screen.queryByRole("complementary", { name: "We count visits, not people" });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** The page tells that its opening goes on, or has ended. Whoever watches for that hears of it a moment later. */
const opening = (state: "play" | "done") =>
  act(async () => {
    root.dataset.intro = state;
    await Promise.resolve();
  });

beforeEach(() => {
  vi.useFakeTimers();
  path.current = "/";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete root.dataset.intro;
  localStorage.clear();
  sessionStorage.clear();
});

test("without an opening it comes after a moment, with the way to the page", () => {
  path.current = "/resume";
  render(<PrivacyNotice />);
  wait(WITHOUT_INTRO_MS - 1);
  expect(notice()).toBeNull();
  wait(1);
  expect(notice()).not.toBeNull();
  expect(screen.getByText("Arkos keeps simple totals of its visits. Who you are and exactly where you are is never saved.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "How we handle privacy" }).getAttribute("href")).toBe("/privacy");
});

test("it waits for the opening, however long that takes, and then until the crest has settled", async () => {
  root.dataset.intro = "play";
  render(<PrivacyNotice />);
  wait(60_000);
  expect(notice()).toBeNull();
  await opening("done");
  wait(AFTER_INTRO_MS - 1);
  expect(notice()).toBeNull();
  wait(1);
  expect(notice()).not.toBeNull();
});

test("an opening that ended before the page's code ran still gets its time", () => {
  root.dataset.intro = "done";
  render(<PrivacyNotice />);
  wait(WITHOUT_INTRO_MS);
  expect(notice()).toBeNull();
  wait(AFTER_INTRO_MS);
  expect(notice()).not.toBeNull();
});

test("closing it lasts between pages, and stores nothing on the device", () => {
  const cookies = document.cookie;
  const { rerender } = render(<PrivacyNotice />);
  wait(WITHOUT_INTRO_MS);
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));
  expect(notice()).toBeNull();
  path.current = "/projects";
  rerender(<PrivacyNotice />);
  wait(60_000);
  expect(notice()).toBeNull();
  expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, cookies]);
});

test("Escape closes it, but not while a window of the page is open", () => {
  render(<PrivacyNotice />);
  wait(WITHOUT_INTRO_MS);
  const dialog = document.body.appendChild(document.createElement("dialog"));
  dialog.setAttribute("open", "");
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(notice()).not.toBeNull();
  dialog.remove();
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(notice()).not.toBeNull();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(notice()).toBeNull();
});

test("the privacy page never shows it, and whoever has been there doesn't get it afterwards", () => {
  path.current = "/privacy";
  const { rerender } = render(<PrivacyNotice />);
  wait(60_000);
  expect(notice()).toBeNull();
  path.current = "/";
  rerender(<PrivacyNotice />);
  wait(60_000);
  expect(notice()).toBeNull();
});

test("its link closes it", () => {
  render(<PrivacyNotice />);
  wait(WITHOUT_INTRO_MS);
  // The test has no site to go to.
  const link = screen.getByRole("link", { name: "How we handle privacy" });
  link.addEventListener("click", (event) => event.preventDefault());
  fireEvent.click(link);
  expect(notice()).toBeNull();
});
