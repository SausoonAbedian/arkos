import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import type { Resume, ResumeEntry } from "@/lib/content";
import { ResumeView } from "./resume-view";

afterEach(cleanup);

const entry = (title: string, change: Partial<ResumeEntry> = {}): ResumeEntry => ({ title, ongoing: false, text: [], tags: [], entries: [], ...change });

const resume: Resume = {
  name: "Ani Petrosyan",
  headline: "Engineer",
  details: "Yerevan, Armenia | ani@example.test",
  summary: ["Builds systems that stay up."],
  sections: [
    entry("Experience", {
      entries: [
        entry("First job", { start: "2021-03", ongoing: true, place: "Yerevan", text: ["Led payments.", "", "- Cut costs by 40%"], tags: ["C#"], entries: [entry("Payments")] }),
        entry("Second job", { start: "2018", end: "2021", tags: ["SQL"], entries: [entry("Reports")] }),
      ],
    }),
    entry("Languages", { text: ["Armenian, English"] }),
  ],
};

test("shows the resume as it is written, with lists where lines start with a dash", () => {
  render(<ResumeView resume={resume} />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Ani Petrosyan");
  expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Experience", "Languages"]);
  for (const words of ["Engineer", "Yerevan, Armenia | ani@example.test", "Builds systems that stay up.", "Mar 2021 – Present · Yerevan", "Led payments.", "Armenian, English"]) expect(screen.getByText(words)).toBeTruthy();
  expect(screen.getAllByRole("listitem").some((item) => item.textContent === "Cut costs by 40%")).toBe(true);
});

test("shows the first job's work at once, and the others on request", () => {
  render(<ResumeView resume={resume} />);
  const [first, second] = screen.getAllByRole("button", { name: "One piece of work" });
  expect(first.getAttribute("aria-expanded")).toBe("true");
  expect(second.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(second);
  expect(second.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("heading", { name: "Reports" })).toBeTruthy();
});

test("choosing a skill fades the work that didn't use it", () => {
  render(<ResumeView resume={resume} />);
  const faded = (name: string) => screen.getByRole("heading", { name }).closest("li.circuit-stop")!.className.includes("opacity-30");
  fireEvent.click(screen.getByRole("button", { name: "SQL" }));
  expect([faded("First job"), faded("Second job")]).toEqual([true, false]);
  fireEvent.click(screen.getByRole("button", { name: "SQL" }));
  expect(faded("First job")).toBe(false);
});

test("offers the resume as two PDFs: the designed one and the plain one", () => {
  render(<ResumeView resume={resume} />);
  const downloads = within(screen.getByRole("list", { name: "Download the resume" })).getAllByRole("link");
  expect(downloads.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Designed PDFIn the Arkos look", "/api/resume/download/designed"],
    ["Plain PDFFor hiring software (ATS)", "/api/resume/download/pdf"],
  ]);
});
