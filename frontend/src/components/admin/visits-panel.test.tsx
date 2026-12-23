import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Visits, VisitRow } from "@/lib/visits";
import { VisitsPanel } from "./visits-panel";

const api = vi.hoisted(() => ({ adminFetch: vi.fn(), downloadFile: vi.fn() }));
vi.mock("@/lib/admin-api", () => api);

const answer = (rows: VisitRow[]): Visits => ({
  zone: "UTC", from: "2026-11-23", fromHour: 0, to: "2026-12-22", toHour: 24, unit: "day", bars: ["2026-12-21", "2026-12-22"], rows, before: [], countries: ["AM"],
  hoursSince: null, today: "2026-12-22", countryFile: { hasKey: true, fileDate: null, checkedAt: null, problem: null },
});
const chart = () => screen.queryByRole("slider", { name: "Page views over time" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T12:00:00Z") });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test("a period without visits says so where the chart would be", async () => {
  api.adminFetch.mockResolvedValue(answer([]));
  render(<VisitsPanel />);
  const section = await screen.findByRole("region", { name: "Page views" });
  expect(within(section).getByText("No page views in this period.")).toBeTruthy();
  expect(chart()).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Resume downloads" }));
  expect(within(await screen.findByRole("region", { name: "Resume downloads" })).getByText("No downloads in this period.")).toBeTruthy();
});

test("ticks that leave nothing are named as the reason, and without them the chart is back", async () => {
  api.adminFetch.mockResolvedValue(answer([{ at: "2026-12-21", what: "/", country: "AM", device: "Desktop", count: 3 }]));
  render(<VisitsPanel />);
  const phone = await screen.findByRole("checkbox", { name: /^Phone/ });
  expect(chart()).toBeTruthy();
  fireEvent.click(phone);
  // The chart's place, the countries and the pages all say the same.
  expect(screen.getAllByText("No page views match the filters.")).toHaveLength(3);
  expect(screen.queryByText("No page views in this period.")).toBeNull();
  expect(chart()).toBeNull();
  fireEvent.click(phone);
  expect(chart()).toBeTruthy();
});

test("a day after today can't be picked, and a range can end today", async () => {
  api.adminFetch.mockResolvedValue(answer([]));
  render(<VisitsPanel />);
  const day = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  await screen.findByRole("button", { name: "22 Dec 2026" });
  expect([day("22 Dec 2026").disabled, day("23 Dec 2026").disabled, day("31 Dec 2026").disabled]).toEqual([false, true, true]);
  fireEvent.click(day("20 Dec 2026"));
  fireEvent.click(day("22 Dec 2026"));
  expect(screen.getByText("20 Dec – 22 Dec 2026")).toBeTruthy();
});
