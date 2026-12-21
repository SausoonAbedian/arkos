import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { PrivacyView } from "./privacy-view";

afterEach(cleanup);

const parts = () => screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

test("says what is counted and what isn't saved, and gives the address to write to", () => {
  render(<PrivacyView email="ani@example.test" />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Privacy");
  expect(parts()).toEqual(["What we count", "What we don't save", "On your device", "Questions"]);
  // Visits are counted by the hour, and the page says so.
  expect(screen.getByText(/the day and the hour.*one total per hour/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "ani@example.test" }).getAttribute("href")).toBe("mailto:ani@example.test");
});

test("without an address there is no part about questions", () => {
  for (const email of [undefined, null, ""]) {
    render(<PrivacyView email={email} />);
    expect(parts()).toEqual(["What we count", "What we don't save", "On your device"]);
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
  }
});
