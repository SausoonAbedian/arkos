import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  MaxEquation,
  Mesh,
  OneFactor,
  ShaderMaterial,
} from "three";
import { growTraces, randomFrom, type Point } from "./traces";

/** How far each piece's quad extends past its line, to leave room for the glow. */
const REACH = 7;
const KIND = { line: 0, dot: 1, ring: 2, square: 3 } as const;

type Piece = { from: Point; to: Point; start: number; seed: number; kind: number };

/** One quad per piece; the shader draws the line and its glow inside it. */
function ribbons(pieces: Piece[]): BufferGeometry {
  const position = new Float32Array(pieces.length * 12);
  const local = new Float32Array(pieces.length * 12);
  const travel = new Float32Array(pieces.length * 12);
  const index: number[] = [];
  pieces.forEach(({ from, to, start, seed, kind }, i) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [ax, ay] = length > 0 ? [(to[0] - from[0]) / length, (to[1] - from[1]) / length] : [1, 0];
    const corners = [
      [-REACH, -REACH],
      [length + REACH, -REACH],
      [length + REACH, REACH],
      [-REACH, REACH],
    ];
    corners.forEach(([u, v], corner) => {
      const at = (i * 4 + corner) * 3;
      // Drawings count downward, the scene counts upward.
      position.set([from[0] + ax * u - ay * v, -(from[1] + ay * u + ax * v), 0], at);
      local.set([u, v, length], at);
      travel.set([start, seed, kind], at);
    });
    // Wound to face the camera after the flip above.
    index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("local", new BufferAttribute(local, 3));
  geometry.setAttribute("travel", new BufferAttribute(travel, 3));
  geometry.setIndex(index);
  return geometry;
}

const vertexShader = /* glsl */ `
  attribute vec3 local, travel;
  varying vec3 vLocal, vTravel;
  varying vec2 vPlace;
  void main() {
    vLocal = local;
    vTravel = travel;
    vPlace = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const distanceToPiece = /* glsl */ `
  float toPiece() {
    if (vTravel.z > 2.5) { vec2 q = abs(vLocal.xy) - 1.6; return max(q.x, q.y); }
    if (vTravel.z > 1.5) return abs(length(vLocal.xy) - 2.6) - 0.1;
    if (vTravel.z > 0.5) return length(vLocal.xy) - 1.9;
    return length(vec2(vLocal.x - clamp(vLocal.x, 0.0, vLocal.z), vLocal.y)) - 0.1;
  }`;

/** The circuits around the crest: dark until electricity arrives, then faintly lit, with pulses running outward. */
export function buildCircuits() {
  const pieces = growTraces().flatMap(({ points, start, pad, seed }) => {
    let travelled = start;
    const lines = points.slice(1).map((to, i): Piece => {
      const piece = { from: points[i], to, start: travelled, seed, kind: KIND.line };
      travelled += Math.hypot(to[0] - points[i][0], to[1] - points[i][1]);
      return piece;
    });
    const end = points[points.length - 1];
    return [...lines, { from: end, to: end, start: travelled, seed, kind: KIND[pad] }];
  });
  const material = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      /** How far the electricity has got, in pixels from the crest. */
      uFront: { value: 0 },
      uEnergy: { value: 0 },
      /** Where the hero's text starts, so the circuits can stay quiet behind it. */
      uTextTop: { value: -200 },
      /** Where the middle of what visitors see is, from the crest. Negative: it is lower, because the text is under the crest. */
      uMiddle: { value: -100 },
      uGold: { value: new Color("#C9943F") },
      uHot: { value: new Color("#FFE9B8") },
    },
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform float uTime, uFront, uEnergy, uTextTop, uMiddle;
      uniform vec3 uGold, uHot;
      varying vec3 vLocal, vTravel;
      varying vec2 vPlace;
      ${distanceToPiece}
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float travelled = vTravel.x + clamp(vLocal.x, 0.0, vLocal.z);
        // Each path conducts at its own speed, so the edge of the charge is ragged.
        float behind = uFront * (0.72 + 0.5 * vTravel.y) - travelled;
        if (behind < 0.0) discard;
        float flicker = 0.65 + 0.35 * hash(floor(uTime * 34.0) + vTravel.y * 91.0);
        float heat = exp(-behind / 260.0) * uEnergy * flicker;
        float beat = mod(uTime * 210.0 + vTravel.y * 5200.0, 5200.0) - travelled;
        float pulse = beat > 0.0 ? exp(-beat / 46.0) * 0.75 : 0.0;
        float bright = heat * 2.6 + pulse;

        float away = toPiece();
        float core = 1.0 - smoothstep(0.15, 1.05, away);
        float halo = exp(-max(away, 0.0) * 0.62) * min(bright, 1.6) * 0.34;
        // The circuits start at the crest, but they fade around the middle of the screen: as far up as down.
        float edge = 1.0 - smoothstep(520.0, 1350.0, length((vPlace - vec2(0.0, uMiddle)) * vec2(0.92, 1.45)));
        float quiet = 1.0 - 0.75 * exp(-pow(abs(vPlace.x) / 330.0, 4.0)) * smoothstep(uTextTop + 30.0, uTextTop - 30.0, vPlace.y);
        vec3 color = mix(uGold, uHot, clamp(bright, 0.0, 1.0)) * (core * (0.15 + bright) + halo);
        gl_FragColor = vec4(color * edge * mix(quiet, 1.0, clamp(heat, 0.0, 1.0)), 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    // The brighter line wins where two meet, so joints don't glow twice.
    blending: CustomBlending,
    blendEquation: MaxEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });
  return { mesh: new Mesh(ribbons(pieces), material), uniforms: material.uniforms };
}

/** A few frames of lightning, flickered through for a moment after the impact. */
export function buildLightning(frames = 7) {
  const random = randomFrom(11);
  const bolt = (from: Point, to: Point, roughness: number): Point[] => {
    let points = [from, to];
    for (let spread = Math.hypot(to[0] - from[0], to[1] - from[1]) * roughness; spread > 3; spread /= 2) {
      points = points.flatMap((point, i): Point[] => {
        if (i === 0) return [point];
        const [px, py] = points[i - 1];
        const middle: Point = [
          (px + point[0]) / 2 + (random() - 0.5) * spread,
          (py + point[1]) / 2 + (random() - 0.5) * spread,
        ];
        return [middle, point];
      });
    }
    return points;
  };
  const material = new ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uHot: { value: new Color("#FFE2A0") } },
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      uniform vec3 uHot;
      varying vec3 vLocal, vTravel;
      varying vec2 vPlace;
      ${distanceToPiece}
      void main() {
        float away = toPiece();
        float light = (1.0 - smoothstep(0.2, 1.3, away)) * 3.0 + exp(-max(away, 0.0) * 0.5) * 0.5;
        gl_FragColor = vec4(uHot * light * uPower * vTravel.y, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });
  const meshes = Array.from({ length: frames }, () => {
    const pieces: Piece[] = [];
    const strike = (points: Point[], strength: number) =>
      points.slice(1).forEach((to, i) => pieces.push({ from: points[i], to, start: 0, seed: strength, kind: KIND.line }));
    for (let i = 0; i < 7; i++) {
      const angle = random() * Math.PI * 2;
      const length = 420 + random() * 620;
      const main = bolt([0, 0], [Math.cos(angle) * length, Math.sin(angle) * length * 0.7], 0.42);
      strike(main, 1);
      for (let fork = 0; fork < 2; fork++) {
        const from = main[Math.floor(main.length * (0.25 + random() * 0.5))];
        const turn = angle + (random() - 0.5) * 1.8;
        const span = 90 + random() * 240;
        strike(bolt(from, [from[0] + Math.cos(turn) * span, from[1] + Math.sin(turn) * span], 0.45), 0.45);
      }
    }
    const mesh = new Mesh(ribbons(pieces), material);
    mesh.visible = false;
    return mesh;
  });
  return { meshes, power: material.uniforms.uPower };
}
