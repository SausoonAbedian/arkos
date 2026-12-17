/**
 * Circuit traces that grow outward from the crest, routed like the ones inside it: random runs at
 * right and 45° angles that never cross, ending in pads. The same seed always gives the same board,
 * so the still picture and the live scene match.
 */
export type Point = [x: number, y: number];
export type Pad = "dot" | "ring" | "square";
export type Trace = {
  points: Point[];
  /** Distance already travelled from the crest where this trace starts, in pixels. */
  start: number;
  pad: Pad;
  seed: number;
};

/** The board, in CSS pixels, centred on the crest. Deep enough that the circuits have faded before it ends, also in tall windows. They fade around a point below the crest. */
export const BOARD = { left: -1440, right: 1440, top: -900, bottom: 1100 };

const SEED = 7;
const CELL = 12;
const DIRECTIONS: Point[] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const PADS: Pad[] = ["dot", "ring", "ring", "square"];

/** Small seeded random number generator (mulberry32). */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where a trace starts, and which of the eight directions it keeps heading back to: 0 is right, 2 down, 4 left, 6 up. */
export type Root = { at: Point; heading: number };
type Options = {
  board: typeof BOARD;
  /** This many around the middle, or exactly these. */
  roots: number | Root[];
  rootRadius?: number;
  maxTraces: number;
  /** Where no trace may go. */
  isBlocked?: (x: number, y: number) => boolean;
};
const AROUND_CREST: Options = { board: BOARD, roots: 52, rootRadius: 92, maxTraces: 1300 };

export function growTraces(seed = SEED, { board, roots, rootRadius = 0, maxTraces, isBlocked } = AROUND_CREST): Trace[] {
  const random = randomFrom(seed);
  const taken = new Set<string>();
  const diagonals = new Set<string>();
  const traces: Trace[] = [];
  const key = (x: number, y: number) => `${x},${y}`;
  const wrap = (direction: number) => (direction + 8) % 8;

  const canStep = (x: number, y: number, direction: number) => {
    const [dx, dy] = DIRECTIONS[direction];
    const [nx, ny] = [x + dx, y + dy];
    if (nx * CELL < board.left || nx * CELL > board.right || ny * CELL < board.top || ny * CELL > board.bottom) return false;
    if (taken.has(key(nx, ny)) || isBlocked?.(nx * CELL, ny * CELL)) return false;
    // Two diagonals can cross between grid points without sharing one.
    return dx === 0 || dy === 0 || !diagonals.has(key(x + nx, y + ny));
  };

  type Walker = { x: number; y: number; direction: number; heading: number; start: number };
  const walkers: Walker[] = [];
  const around = (count: number) =>
    Array.from({ length: count }, (_, i): Root => {
      const angle = ((i + random() * 0.6) / count) * Math.PI * 2;
      return { at: [Math.cos(angle) * rootRadius, Math.sin(angle) * rootRadius], heading: wrap(Math.round((angle / (Math.PI * 2)) * 8)) };
    });
  for (const { at, heading } of typeof roots === "number" ? around(roots) : roots) {
    const [x, y] = [Math.round(at[0] / CELL), Math.round(at[1] / CELL)];
    if (taken.has(key(x, y))) continue;
    taken.add(key(x, y));
    walkers.push({ x, y, direction: heading, heading, start: 0 });
  }

  while (walkers.length > 0 && traces.length < maxTraces) {
    const walker = walkers.splice(Math.floor(random() * Math.min(walkers.length, 24)), 1)[0];
    let { x, y, direction } = walker;
    const cells: Point[] = [[x, y]];
    const limit = 8 + Math.floor(random() * 26);
    let run = 1 + Math.floor(random() * 4);
    let distance = walker.start;

    for (let step = 0; step < limit; step++) {
      if (run-- <= 0 || !canStep(x, y, direction)) {
        // Turn by 45°, preferring to head back outward; a right-angle turn is the last resort.
        const side = random() < 0.5 ? 1 : -1;
        const drift = wrap(direction - walker.heading + 4) - 4;
        const turns = drift === 0 ? [side, -side] : [-Math.sign(drift), Math.sign(drift)];
        const next = [...turns, 2 * side, -2 * side].map((turn) => wrap(direction + turn)).find((d) => canStep(x, y, d));
        if (next === undefined) break;
        if (random() < 0.62) walkers.push({ x, y, direction, heading: walker.heading, start: distance });
        direction = next;
        run = 1 + Math.floor(random() * 5);
      }
      const [dx, dy] = DIRECTIONS[direction];
      if (dx !== 0 && dy !== 0) diagonals.add(key(2 * x + dx, 2 * y + dy));
      x += dx;
      y += dy;
      taken.add(key(x, y));
      cells.push([x, y]);
      distance += Math.hypot(dx, dy) * CELL;
    }

    if (cells.length < 3) continue;
    walkers.push({ x, y, direction: wrap(direction + (random() < 0.5 ? 1 : -1)), heading: walker.heading, start: distance });
    traces.push({
      points: withoutMidpoints(cells).map(([cx, cy]) => [cx * CELL, cy * CELL]),
      start: walker.start,
      pad: PADS[Math.floor(random() * PADS.length)],
      seed: random(),
    });
  }
  return traces;
}

function withoutMidpoints(cells: Point[]): Point[] {
  return cells.filter(([x, y], i) => {
    if (i === 0 || i === cells.length - 1) return true;
    const [px, py] = cells[i - 1];
    const [nx, ny] = cells[i + 1];
    return x - px !== nx - x || y - py !== ny - y;
  });
}
