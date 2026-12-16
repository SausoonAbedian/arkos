import {
  BufferAttribute,
  CanvasTexture,
  Color,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Path,
  RepeatWrapping,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  Vector2,
  type Texture,
} from "three";
import shapes from "./crest-shapes.json";
import { randomFrom } from "./traces";

/** The crest's drawing is 400 units wide and centred on 200, 200. The model keeps those units. */
export const CREST_UNITS = 400;
const DEPTH = 22;
const RIM = { outside: 3.4, inside: 4.2, proud: 7 };

const place = (x: number, y: number) => new Vector2(x - CREST_UNITS / 2, CREST_UNITS / 2 - y);

/** The approved outline, with its two curves turned into short straight runs. */
function shieldOutline(): Vector2[] {
  const points: Vector2[] = [];
  let pen = new Vector2();
  for (const [, command, numbers] of shapes.shield.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    const values = numbers.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (command === "Q") {
      const from = pen;
      const control = place(values[0], values[1]);
      const to = place(values[2], values[3]);
      for (let i = 1; i <= 28; i++) {
        const t = i / 28;
        const curve = (a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
        points.push(new Vector2(curve(from.x, control.x, to.x), curve(from.y, control.y, to.y)));
      }
      pen = to;
    } else if (command !== "Z") {
      pen = place(values[0], values[1]);
      points.push(pen);
    }
  }
  return points;
}

/** Moves every edge of a clockwise outline outward by the same distance (negative: inward). */
function offset(points: Vector2[], distance: number): Vector2[] {
  return points.map((point, i) => {
    const before = point.clone().sub(points[(i + points.length - 1) % points.length]).normalize();
    const after = points[(i + 1) % points.length].clone().sub(point).normalize();
    const normal = new Vector2(-before.y - after.y, before.x + after.x).normalize();
    const stretch = 1 / Math.max(0.5, normal.dot(new Vector2(-before.y, before.x)));
    return point.clone().addScaledVector(normal, distance * stretch);
  });
}

/** Fine vertical brushing, so the gold catches light like worked metal. */
function brushedMetal(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  const random = randomFrom(4);
  context.fillStyle = "#8a8a8a";
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const shade = Math.floor(90 + random() * 150);
    context.fillStyle = `rgba(${shade},${shade},${shade},0.22)`;
    context.fillRect(random() * 256, random() * 256, 1, 12 + random() * 60);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(0.02, 0.02);
  return texture;
}

/** The soft light the A throws on the board, blurred from its own plates: a tight halo and a wide one. */
function letterLight(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "black";
  context.fillRect(0, 0, 512, 512);
  context.scale(512 / CREST_UNITS, 512 / CREST_UNITS);
  const plates = new Path2D();
  for (const { points } of shapes.plates) {
    points.forEach(([x, y], i) => (i === 0 ? plates.moveTo(x, y) : plates.lineTo(x, y)));
    plates.closePath();
  }
  context.globalCompositeOperation = "lighter";
  context.filter = "blur(5px)";
  context.fillStyle = "rgb(255 0 0)";
  context.fill(plates);
  context.filter = "blur(22px)";
  context.fillStyle = "rgb(0 255 0)";
  context.fill(plates);
  return new CanvasTexture(canvas);
}

/** The crest's own circuit board, with light running through it. */
function boardMaterial(board: Texture) {
  return new ShaderMaterial({
    uniforms: {
      uBoard: { value: board },
      uLetter: { value: letterLight() },
      uTime: { value: 0 },
      uCharge: { value: 0 },
      uTilt: { value: new Vector2() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPlace;
      void main() {
        vPlace = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBoard, uLetter;
      uniform float uTime, uCharge;
      uniform vec2 uTilt;
      varying vec2 vPlace;
      void main() {
        vec3 color = texture2D(uBoard, vPlace / ${CREST_UNITS}.0 + 0.5).rgb;
        // Only the circuits are bright enough to count as wire.
        float wire = smoothstep(0.06, 0.3, color.r);
        float reach = length(vPlace * vec2(1.0, 0.8));
        float wave = exp(-pow((reach - mod(uTime * 46.0, 330.0)) / 16.0, 2.0));
        float sheen = exp(-pow((vPlace.x + vPlace.y * 0.5 - uTilt.x * 420.0) / 70.0, 2.0));
        color *= 1.0 + wire * (wave * 1.5 + sheen * 0.8 + uCharge * 7.0);
        vec4 letter = texture2D(uLetter, vPlace / ${CREST_UNITS}.0 + 0.5);
        color += (vec3(1.0, 0.45, 0.06) * letter.r * 0.42 + vec3(1.0, 0.36, 0.05) * letter.g * 0.2) * (1.0 + uCharge * 5.0);
        gl_FragColor = vec4(color, 1.0);
      }`,
  });
}

const TONES: Record<string, [y: number, color: string][]> = {
  hot: [[128, "#FFFDF6"], [33, "#FFEFC8"], [-88, "#FFCF78"]],
  amber: [[32, "#FFC968"], [-74, "#D28A2A"]],
};

function toneAt(tone: string, y: number): Color {
  const stops = TONES[tone];
  const below = stops.findIndex(([stop]) => stop <= y);
  const next = below === -1 ? stops.length - 1 : Math.max(1, below);
  const [fromY, from] = stops[next - 1];
  const [toY, to] = stops[next];
  const amount = Math.min(1, Math.max(0, (fromY - y) / (fromY - toY)));
  return new Color(from).lerp(new Color(to), amount);
}

/** The frame's own gold: the crest's diagonal gradient, from its top left corner to its bottom right. */
function goldGradient(geometry: ExtrudeGeometry) {
  const stops: [at: number, color: Color][] = [
    [0, "#a87b34"], [0.28, "#f3d493"], [0.5, "#b98f47"], [0.72, "#ffe9b4"], [1, "#b08137"],
  ].map(([at, color]) => [at as number, new Color(color as string)]);
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const at = Math.min(1, Math.max(0, (position.getX(i) + 142) / 568 + (172 - position.getY(i)) / 700));
    const next = Math.max(1, stops.findIndex(([stop]) => stop >= at));
    const [[fromAt, from], [toAt, to]] = [stops[next - 1], stops[next]];
    from.clone().lerp(to, (at - fromAt) / (toAt - fromAt)).toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  return geometry;
}

/** Front faces run from pale to amber, as in the crest; the sides are darker, so the depth shows. */
function plateGeometry(points: number[][], tone: string, depth: number) {
  const geometry = new ExtrudeGeometry(new Shape(points.map(([x, y]) => place(x, y))), {
    depth,
    bevelEnabled: true,
    bevelThickness: 1.1,
    bevelSize: 0.8,
    bevelOffset: -0.8,
    bevelSegments: 2,
  });
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const color = toneAt(tone, position.getY(i));
    const facing = Math.max(0, normal.getZ(i));
    const light = 0.2 + 0.8 * facing;
    colors.set(
      [color.r * light, color.g * light * (0.72 + 0.28 * facing), color.b * light * (0.4 + 0.6 * facing)],
      i * 3,
    );
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  return geometry;
}

export function buildCrest(board: Texture) {
  board.colorSpace = SRGBColorSpace;
  board.anisotropy = 8;
  const crest = new Group();
  const outline = shieldOutline();

  const rim = new Shape(offset(outline, RIM.outside));
  rim.holes.push(new Path(offset(outline, -RIM.inside)));
  const rimMesh = new Mesh(
    goldGradient(new ExtrudeGeometry(rim, {
      depth: DEPTH + RIM.proud,
      bevelEnabled: true,
      bevelThickness: 2.4,
      bevelSize: 1.8,
      bevelOffset: -1.8,
      bevelSegments: 4,
    })),
    new MeshPhysicalMaterial({
      color: "#ffffff",
      vertexColors: true,
      metalness: 1,
      roughness: 0.6,
      roughnessMap: brushedMetal(),
      clearcoat: 0.35,
      clearcoatRoughness: 0.2,
      envMapIntensity: 1,
    }),
  );
  rimMesh.position.z = -DEPTH / 2;

  const body = new Mesh(
    new ExtrudeGeometry(new Shape(outline), { depth: DEPTH - 4, bevelEnabled: false }),
    new MeshPhysicalMaterial({ color: "#3a2a12", metalness: 1, roughness: 0.5 }),
  );
  body.position.z = -DEPTH / 2;

  const boardMesh = new Mesh(new ShapeGeometry(new Shape(outline)), boardMaterial(board));
  boardMesh.position.z = DEPTH / 2 - 3;

  // The A's plates sit at different heights, so it has real layers when the crest turns.
  const glow = new MeshBasicMaterial({ vertexColors: true });
  const letter = new Group();
  shapes.plates.forEach(({ points, tone }, i) => {
    const raised = tone === "hot";
    const plate = new Mesh(plateGeometry(points, tone, raised ? 9 : 6), glow);
    plate.position.z = DEPTH / 2 + (raised ? (i === 0 ? 11 : 7) : 1);
    letter.add(plate);
  });

  crest.add(rimMesh, body, boardMesh, letter);
  return { crest, glow, board: boardMesh.material };
}
