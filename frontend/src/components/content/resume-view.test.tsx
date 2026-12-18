import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import type { Block, PublicPage } from "@/lib/content";
import { ResumeView } from "./resume-view";

afterEach(cleanup);

const block = (id: string, change: Partial<Block> = {}): Block => ({ id, text: { en: { title: id } }, ongoing: false, tags: [], blocks: [], ...change });

const page: PublicPage = {
  body: {
    header: { en: { title: "Ani Petrosyan", subtitle: "Engineer" } },
    blocks: [
      block("Experience", {
        blocks: [
          block("First job", { start: "2021", ongoing: true, tags: ["C#"], blocks: [block("Payments")] }),
          block("Second job", { start: "2018", end: "2021", tags: ["SQL"], blocks: [block("Reports")] }),
        ],
      }),
    ],
  },
  photos: {},
};

test("shows the first job's work at once, and the others on request", () => {
  render(<ResumeView page={page} />);
  const [first, second] = screen.getAllByRole("button", { name: "One piece of work" });
  expect(first.getAttribute("aria-expanded")).toBe("true");
  expect(second.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(second);
  expect(second.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("heading", { name: "Reports" })).toBeTruthy();
});

test("choosing a skill fades the work that didn't use it", () => {
  render(<ResumeView page={page} />);
  const faded = (name: string) => screen.getByRole("heading", { name }).closest("li.circuit-stop")!.className.includes("opacity-30");
  fireEvent.click(screen.getByRole("button", { name: "SQL" }));
  expect([faded("First job"), faded("Second job")]).toEqual([true, false]);
  fireEvent.click(screen.getByRole("button", { name: "SQL" }));
  expect(faded("First job")).toBe(false);
});

test("offers the resume as a PDF, and in no other format", () => {
  render(<ResumeView page={page} />);
  expect(screen.getByRole("link", { name: "Download the resume as a PDF" }).getAttribute("href")).toBe("/api/resume/download/pdf");
  expect(screen.queryByRole("link", { name: /Word|Markdown/ })).toBeNull();
});
