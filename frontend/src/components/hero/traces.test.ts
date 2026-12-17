// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { BOARD, growTraces } from "./traces";

const traces = growTraces();

test("the circuits are the same every time, so the still and live versions match", () => {
  expect(growTraces()).toEqual(traces);
});

test("every circuit stays on the board and bends only at 45° steps", () => {
  for (const { points } of traces) {
    points.forEach(([x, y], i) => {
      expect(x >= BOARD.left && x <= BOARD.right && y >= BOARD.top && y <= BOARD.bottom).toBe(true);
      if (i === 0) return;
      const [dx, dy] = [Math.abs(x - points[i - 1][0]), Math.abs(y - points[i - 1][1])];
      expect(dx === 0 || dy === 0 || dx === dy).toBe(true);
    });
  }
});

test("circuits never run through each other", () => {
  const seen = new Set<string>();
  for (const { points } of traces) {
    for (let i = 1; i < points.length; i++) {
      const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
      const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / 12;
      for (let s = 1; s <= steps; s++) {
        const cell = `${ax + ((bx - ax) / steps) * s},${ay + ((by - ay) / steps) * s}`;
        expect(seen.has(cell)).toBe(false);
        seen.add(cell);
      }
    }
  }
});

test("the still artwork was rebuilt after the last change to the circuits", () => {
  const svg = readFileSync("public/traces.svg", "utf8");
  const path = `M${traces[0].points.map(([x, y]) => `${x} ${y}`).join("L")}`;
  expect(svg).toContain(path);
  expect(svg.match(/<(circle|rect) /g)).toHaveLength(traces.length);
});

test("circuits can start from given places, and stay out of what is blocked", () => {
  const board = { left: 0, right: 600, top: 0, bottom: 400 };
  const isBlocked = (x: number, y: number) => x > 240 && x < 360 && y > 120 && y < 240;
  const grown = growTraces(3, { board, roots: [{ at: [240, 180], heading: 4 }, { at: [360, 180], heading: 0 }], maxTraces: 200, isBlocked });
  const starts = grown.filter(({ start }) => start === 0).map(({ points }) => points[0]);
  expect(starts).toContainEqual([240, 180]);
  expect(starts).toContainEqual([360, 180]);
  for (const { points } of grown) for (const [x, y] of points) expect(isBlocked(x, y)).toBe(false);
  // They reach both ends.
  const across = grown.flatMap(({ points }) => points.map(([x]) => x));
  expect(Math.min(...across)).toBeLessThan(60);
  expect(Math.max(...across)).toBeGreaterThan(540);
});
