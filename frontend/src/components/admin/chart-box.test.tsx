import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VisitsChart } from "./visits-chart";

// A window of 1280 px with a scrollbar of 15 px, and a box beside the pointer of 200 px. Nothing is laid out here, so the sizes are given.
const [WINDOW, VISIBLE, BOX] = [1280, 1265, 200];

beforeEach(() => {
  vi.stubGlobal("innerWidth", WINDOW);
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(VISIBLE);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(BOX);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** How far from the left the box's right edge is. */
const edge = (inside: HTMLElement) => parseFloat(inside.closest<HTMLElement>(".fixed")!.style.left) + BOX;

test("the box beside the pointer in the Visits chart stays clear of the scrollbar", () => {
  render(<VisitsChart stacks={[{ key: "2026-12-22", label: "22 Dec 2026", total: 4, parts: [{ name: "AM", count: 4 }] }]} colorOf={() => "#338ced"} what="Page views" />);
  const bar = screen.getByRole("slider").firstElementChild!;
  fireEvent.pointerMove(bar, { clientX: 1250, clientY: 300 });
  expect(edge(screen.getByText("Armenia"))).toBe(VISIBLE - 8);
  // With room to spare it stands right beside the pointer.
  fireEvent.pointerMove(bar, { clientX: 400, clientY: 300 });
  expect(edge(screen.getByText("Armenia"))).toBe(400 + 16 + BOX);
});
