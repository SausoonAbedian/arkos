import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { site } from "@/content/site";
import { PrivacyView } from "./privacy-view";

test("says what is counted and what isn't saved, and gives the address to write to", () => {
  render(<PrivacyView />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Privacy");
  expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["What we count", "What we don't save", "On your device", "Questions"]);
  // Visits are counted by the hour, and the page says so.
  expect(screen.getByText(/the day and the hour.*one total per hour/)).toBeTruthy();
  expect(screen.getByRole("link", { name: site.contact.email }).getAttribute("href")).toBe(`mailto:${site.contact.email}`);
});
