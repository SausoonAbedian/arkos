import { growTraces, randomFrom, type Root, type Trace } from "@/components/hero/traces";

/** Draws one frame. "front" is how far the circuits have appeared, in pixels from where they start. "time" is in seconds. */
type Draw = (ctx: CanvasRenderingContext2D, front: number, time: number) => void;
/** Everything is there once the front has gone "length" pixels. */
export type Circuits = { draw: Draw; length: number };
export type CircuitName = "about" | "projects" | "leetcode" | "changelog";
/** A part of the card that circuits start from, in pixels from the card's corner. */
export type Box = { left: number; top: number; width: number; height: number };

const GOLD = "212 162 76";
const AMBER = "255 201 104";
const PIN_GAP = 24;
/** How far behind the front a wire has fully appeared, in pixels. The longer, the softer. */
const FADE = 600;
/** One pulse runs this far before the next one starts, as fast as around the crest. */
const PULSE_EVERY = 5200;
const PULSE_SPEED = 210;

const isInside = (boxes: Box[], x: number, y: number) =>
  boxes.some(({ left, top, width, height }) => x > left && x < left + width && y > top && y < top + height);

/** Pins along the sides of a box, like a chip's. Their wires all turn the same way. */
function pins({ left, top, width, height }: Box): Root[] {
  const along = (length: number) => Array.from({ length: Math.floor(length / PIN_GAP) }, (_, i) => (i + 0.5) * PIN_GAP);
  return [
    ...along(height).flatMap((y): Root[] => [{ at: [left, top + y], heading: 5 }, { at: [left + width, top + y], heading: 1 }]),
    ...along(width).flatMap((x): Root[] => [{ at: [left + x, top], heading: 7 }, { at: [left + x, top + height], heading: 3 }]),
  ];
}

/** The same around a circle, such as the chart. */
function pinsAround(x: number, y: number, radius: number): Root[] {
  const count = Math.round((radius * 2 * Math.PI) / PIN_GAP);
  return Array.from({ length: count }, (_, i): Root => {
    const turn = i / count;
    return { at: [x + Math.cos(turn * Math.PI * 2) * radius, y + Math.sin(turn * Math.PI * 2) * radius], heading: Math.round(turn * 8 + 1) % 8 };
  });
}

type Plan = { seed: number; roots: Root[]; isBlocked: (x: number, y: number) => boolean };

const PLANS: Record<CircuitName, (boxes: Box[]) => Plan> = {
  /** From the crest with its plates. */
  about: (boxes) => ({ seed: 19, roots: boxes.flatMap(pins), isBlocked: (x, y) => isInside(boxes, x, y) }),
  /** From the board in the middle to both sides. Where the boards are stacked, from all of them. */
  projects: (boxes) => {
    const isStacked = boxes.length > 1 && boxes[0].left === boxes[1].left;
    const starts = isStacked ? boxes : [boxes[Math.floor(boxes.length / 2)]];
    return { seed: 4, roots: starts.flatMap(pins), isBlocked: (x, y) => isInside(boxes, x, y) };
  },
  /** From the round chart. */
  leetcode: ([box]) => {
    const radius = box.height / 2;
    const [x, y] = [box.left + radius, box.top + radius];
    return { seed: 31, roots: pinsAround(x, y, radius + 8), isBlocked: (px, py) => Math.hypot(px - x, py - y) < radius };
  },
  /** From the golden line, to both sides. */
  changelog: (boxes) => ({ seed: 12, roots: boxes.flatMap(pins), isBlocked: (x, y) => isInside(boxes, x, y) }),
};

function wire({ points }: Trace): Path2D {
  const path = new Path2D();
  for (const [x, y] of points) path.lineTo(x, y);
  return path;
}

/** The end of a wire: a dot, a ring or a square, like the hero's. */
function addPad(path: Path2D, { points, pad }: Trace) {
  const [x, y] = points[points.length - 1];
  if (pad === "square") path.rect(x - 2.5, y - 2.5, 5, 5);
  else {
    path.moveTo(x + 2.5, y);
    path.arc(x, y, 2.5, 0, Math.PI * 2);
  }
}

/** The card's circuits: they appear softly from where they start, with only a pulse here and there. */
export function growCircuits(name: CircuitName, width: number, height: number, boxes: Box[]): Circuits {
  if (boxes.length === 0) return { draw: () => {}, length: 1 };
  const { seed, roots, isBlocked } = PLANS[name](boxes);
  const random = randomFrom(seed);
  const traces = growTraces(seed, {
    isBlocked,
    // In random order, so no side of a box gets all the room first.
    roots: roots.map((root) => ({ root, order: random() })).sort((a, b) => a.order - b.order).map(({ root }) => root),
    board: { left: -24, right: width + 24, top: -24, bottom: height + 24 },
    // They stop by themselves once the card is full.
    maxTraces: Infinity,
  });

  const lines = new Path2D();
  const filled = new Path2D();
  const rings = new Path2D();
  const wires = traces.map((trace) => {
    const path = wire(trace);
    const pad = new Path2D();
    addPad(pad, trace);
    lines.addPath(path);
    (trace.pad === "ring" ? rings : filled).addPath(pad);
    const length = trace.points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - trace.points[i][0], y - trace.points[i][1]), 0);
    return { path, pad, isRing: trace.pad === "ring", start: trace.start, length, seed: trace.seed };
  });
  // Each wire appears at its own speed, so there is no edge to see.
  const reachedBy = (front: number, seed: number) => front * (1 + 0.35 * seed);
  const farthest = wires.reduce((most, { start, length, seed }) => Math.max(most, (start + length + FADE) / reachedBy(1, seed)), 0);

  const stretchOf = (ctx: CanvasRenderingContext2D, path: Path2D, from: number, to: number, length: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.setLineDash([to - from, length + 10]);
    ctx.lineDashOffset = -from;
    ctx.stroke(path);
  };
  const LINE = 0.36;
  const PAD = 0.5;

  const draw: Draw = (ctx, front, time) => {
    /** How much of a wire has appeared, from 0 to 1. */
    const shownOf = ({ start, length, seed }: (typeof wires)[number]) => Math.min(1, Math.max(0, (reachedBy(front, seed) - start) / (length + FADE)));
    ctx.lineWidth = 1.2;
    ctx.lineJoin = "round";
    ctx.setLineDash([]);
    if (front >= farthest) {
      ctx.strokeStyle = `rgb(${GOLD} / ${LINE})`;
      ctx.stroke(lines);
      // Rings are hollow: the wire doesn't show through.
      ctx.globalCompositeOperation = "destination-out";
      ctx.fill(rings);
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = ctx.fillStyle = `rgb(${GOLD} / ${PAD})`;
      ctx.stroke(rings);
      ctx.fill(filled);
    } else {
      for (const each of wires) {
        const shown = shownOf(each);
        if (shown === 0) continue;
        ctx.strokeStyle = `rgb(${GOLD} / ${LINE * shown})`;
        ctx.stroke(each.path);
        if (each.isRing) {
          ctx.globalCompositeOperation = "destination-out";
          ctx.fill(each.pad);
          ctx.globalCompositeOperation = "source-over";
        }
        ctx.strokeStyle = ctx.fillStyle = `rgb(${GOLD} / ${PAD * shown})`;
        if (each.isRing) ctx.stroke(each.pad);
        else ctx.fill(each.pad);
      }
    }
    for (const each of wires) {
      const { path, start, length, seed } = each;
      const at = ((time * PULSE_SPEED + seed * PULSE_EVERY) % PULSE_EVERY) - start;
      if (at <= 0 || at > length + 90) continue;
      const shown = shownOf(each);
      if (shown === 0) continue;
      for (const [tail, strength] of [[90, 0.2], [45, 0.3], [16, 0.6]]) {
        const from = Math.max(0, at - tail);
        const to = Math.min(length, at);
        if (to > from) stretchOf(ctx, path, from, to, length, `rgb(${AMBER} / ${strength * shown})`);
      }
    }
    ctx.setLineDash([]);
  };
  return { draw, length: farthest };
}
