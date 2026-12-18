import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Vector2,
  type Material,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { randomFrom } from "./traces";

export function disposeTree(root: Object3D) {
  root.traverse((object) => {
    if (!(object instanceof Mesh || object instanceof LineSegments)) return;
    object.geometry.dispose();
    for (const material of [object.material].flat() as Material[]) {
      const { roughnessMap } = material as { roughnessMap?: { dispose(): void } | null };
      roughnessMap?.dispose();
      material.dispose();
    }
  });
}

/** Bright panels around the crest, so the gold has something to reflect. */
export function buildReflections(renderer: WebGLRenderer) {
  const room = new Scene();
  room.background = new Color("#b39c78");
  const panel = (color: string, power: number, width: number, height: number, at: [number, number, number]) => {
    const mesh = new Mesh(
      new PlaneGeometry(width, height),
      new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }),
    );
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  // Straight ahead, broken into bars so the light sweeps over the frame as the crest turns.
  panel("#fff0d4", 1.05, 9, 9, [0, 0, 9]);
  panel("#fff4dc", 2.6, 1.1, 8, [-2.2, 0.5, 8]);
  panel("#6b5836", 1, 1.6, 8, [2.4, 0, 8]);
  // Around the sides, for the bevels.
  panel("#fff2d6", 3.4, 5, 2.4, [-3, 5, 3]);
  panel("#ffcf86", 2.6, 1.4, 7, [6, 1, 2]);
  panel("#ffb04a", 1.8, 7, 1.2, [0, -5, 2.5]);
  panel("#ffe6b8", 2, 4, 4, [0, 1, -7]);
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(room, 0.03);
  generator.dispose();
  disposeTree(room);
  return target;
}

/** Gold dust that streaks past on the way in, then bursts outward on impact. */
export function buildSparks(count = 420) {
  const random = randomFrom(21);
  const seeds = Array.from({ length: count }, () => ({
    angle: random() * Math.PI * 2,
    radius: 160 + random() ** 0.6 * 1500,
    depth: random(),
    speed: 0.35 + random() * 0.9,
  }));
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(count * 6), 3);
  geometry.setAttribute("position", position);
  const material = new LineBasicMaterial({
    color: "#ffcf86",
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;

  return {
    lines,
    /** progress: 0 to 1 along the approach */
    streak(progress: number, time: number) {
      seeds.forEach(({ angle, radius, depth, speed }, i) => {
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        const z = ((depth * 6000 + time * 2600 * speed + progress ** 3 * 5200) % 6000) - 4800;
        position.setXYZ(i * 2, x, y, z);
        position.setXYZ(i * 2 + 1, x, y, z - 14 - progress ** 2 * 420 * speed);
      });
      position.needsUpdate = true;
      material.opacity = 0.1 + progress * 0.6;
    },
    /** since: seconds after the impact */
    burst(since: number) {
      seeds.forEach(({ angle, depth, speed }, i) => {
        const at = (t: number): [number, number, number] => {
          const reach = 100 + (1 - Math.exp(-t * 2.4)) * 900 * speed;
          return [Math.cos(angle) * reach, Math.sin(angle) * reach * 0.8 - 260 * t * t * speed, depth * 420 * t];
        };
        position.setXYZ(i * 2, ...at(since));
        position.setXYZ(i * 2 + 1, ...at(Math.max(0, since - 0.028)));
      });
      position.needsUpdate = true;
      material.opacity = Math.max(0, 1 - since / 1.1) ** 1.5;
    },
  };
}

/** What the glass does when it's hit: a ripple, split colors and a flash, all from the point of impact. */
export const impactShader = {
  uniforms: {
    tDiffuse: { value: null },
    uCentre: { value: new Vector2(0.5, 0.5) },
    uAspect: { value: 1 },
    uRing: { value: 0 },
    uForce: { value: 0 },
    uFlash: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCentre;
    uniform float uAspect, uRing, uForce, uFlash;
    varying vec2 vUv;
    void main() {
      vec2 away = (vUv - uCentre) * vec2(uAspect, 1.0);
      float reach = length(away);
      vec2 outward = reach > 0.0001 ? away / reach / vec2(uAspect, 1.0) : vec2(0.0);
      float ring = exp(-pow((reach - uRing) / 0.055, 2.0));
      vec2 uv = vUv - outward * ring * uForce * 0.05;
      vec2 split = outward * uForce * (0.003 + ring * 0.012 + reach * 0.005);
      vec3 color = vec3(texture2D(tDiffuse, uv + split).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - split).b);
      color += vec3(1.0, 0.62, 0.24) * (uFlash * exp(-reach * 2.1) * 1.7 + ring * uForce * 0.16);
      gl_FragColor = vec4(color, 1.0);
    }`,
};
