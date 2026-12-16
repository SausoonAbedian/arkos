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
