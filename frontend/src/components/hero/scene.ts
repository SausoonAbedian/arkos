import {
  Color,
  DirectionalLight,
  Group,
  HalfFloatType,
  PerspectiveCamera,
  Scene,
  TextureLoader,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { buildCrest, CREST_UNITS } from "./crest-model";
import { buildReflections, buildSparks, disposeTree, impactShader } from "./effects";
import { buildCircuits, buildLightning } from "./electricity";
import { INTRO, TOUCH_QUERY } from "./intro";

const INK = "#0b0b0d";
const FIELD_OF_VIEW = 34;
/** How far behind the page the crest starts its run. */
const START_DEPTH = 14000;
/** Farther than any circuit reaches. */
const FULLY_CHARGED = 6000;
const LIGHTNING_SECONDS = 0.85;
const SPARK_SECONDS = 1.1;
const BLOOM = 0.16;
/** Below 18 frames per second for this long without a break, and the still version is kinder. */
const SLOW_FRAME = 1 / 18;
const SLOW_SECONDS = 0.7;
/** One long pause, such as another program starting, counts for no more than this. */
const LONGEST_FRAME = 0.25;
/** On phones and tablets, from this many seconds after the impact, half as many frames spare the battery. */
const CALM_AFTER = 4;
const CALM_MS = 30;

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

export type HeroScene = { skip: () => void; dispose: () => void };

type Options = {
  canvas: HTMLCanvasElement;
  /** The still crest. The live one settles exactly where it is. */
  place: HTMLElement;
  playIntro: boolean;
  onFirstFrame: () => void;
  /** The impact is over enough for the text to appear. */
  onText: () => void;
  /** Too slow, or the device took the graphics card away. */
  onFail: () => void;
};

export async function createHeroScene(options: Options): Promise<HeroScene> {
  const { canvas, place } = options;
  const boardTexture = await new TextureLoader().loadAsync("/crest-board.svg");

  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  const scene = new Scene();
  scene.background = new Color(INK);
  const reflections = buildReflections(renderer);
  scene.environment = reflections.texture;
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 10, 30000);

  const model = buildCrest(boardTexture);
  const holder = new Group();
  holder.add(model.crest);
  const light = new DirectionalLight("#fff1cf", 1.1);
  light.position.set(-400, 700, 900);
  const circuits = buildCircuits();
  circuits.mesh.position.z = -40;
  const lightning = buildLightning();
  const sparks = buildSparks();
  const stage = new Group();
  stage.add(circuits.mesh, holder, sparks.lines, ...lightning.meshes);
  scene.add(stage, light);

  const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
  const bloom = new UnrealBloomPass(new Vector2(1, 1), BLOOM, 0.5, 0.9);
  const impact = new ShaderPass(impactShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(impact);
  composer.addPass(new OutputPass());

  // One scene unit is one CSS pixel at z = 0, so the live crest lines up with the still one.
  let distance = 1;
  let crestSize = 1;
  let windowHeight = 1;
  /** The middle of the window, where the crest strikes, seen from where it rests. */
  const middle = new Vector2();
  function layout() {
    const frame = canvas.getBoundingClientRect();
    const spot = place.getBoundingClientRect();
    if (frame.width === 0 || spot.width === 0) return;
    renderer.setSize(frame.width, frame.height, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(frame.width, frame.height);
    distance = frame.height / 2 / Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
    camera.aspect = frame.width / frame.height;
    camera.position.z = distance;
    camera.updateProjectionMatrix();
    crestSize = spot.width;
    windowHeight = Math.min(frame.height, innerHeight);
    stage.position.set(
      spot.left + spot.width / 2 - frame.left - frame.width / 2,
      frame.height / 2 - (spot.top + spot.height / 2 - frame.top),
      0,
    );
    middle.set(-stage.position.x, (frame.height - windowHeight) / 2 - stage.position.y);
    circuits.uniforms.uTextTop.value = -spot.height * 0.46;
    // The header and the footer cover the ends of the window.
    const [header, footer] = ["header", "footer"].map((bar) => document.querySelector<HTMLElement>(bar)?.offsetHeight ?? 0);
    circuits.uniforms.uMiddle.value = middle.y + (footer - header) / 2;
    impact.uniforms.uAspect.value = camera.aspect;
    impact.uniforms.uCentre.value.set(0.5, 1 - windowHeight / 2 / frame.height);
    sparks.lines.position.set(middle.x, middle.y, 0);
  }

  const pointer = new Vector2();
  const tilt = new Vector2();
  const onPointer = (event: PointerEvent) => {
    // A finger is scrolling, and would leave the crest tilted.
    if (event.pointerType === "touch") return;
    const spot = place.getBoundingClientRect();
    pointer.set(
      clamp((event.clientX - spot.left - spot.width / 2) / (innerWidth / 2), -1, 1),
      clamp((event.clientY - spot.top - spot.height / 2) / (innerHeight / 2), -1, 1),
    );
  };

  /** Seconds since the impact; negative while the crest is still on its way. */
  let since = options.playIntro ? -INTRO.approach : FULLY_CHARGED;
  let time = 0;

  function approach(hitZ: number) {
    const t = 1 + since / INTRO.approach;
    // Covers an equal share of the remaining distance each moment, so it keeps growing the whole way in.
    const near = distance - hitZ;
    holder.position.set(middle.x, middle.y, distance - (distance + START_DEPTH) * (near / (distance + START_DEPTH)) ** (t ** 1.35));
    holder.rotation.set(Math.sin(t * Math.PI) * 0.35, -((1 - t) ** 1.4) * Math.PI * 3, (1 - t) * 0.5);
    model.board.uniforms.uCharge.value = t ** 6 * 0.5;
    sparks.streak(t, time);
  }

  function strike(hitZ: number) {
    const decay = Math.exp(-since * 5);
    const settled = 1 - Math.exp(-since * 4.6) * Math.cos(since * 5.2);
    const calm = clamp(since / INTRO.recoil);
    holder.position.set(
      mix(middle.x, 0, settled),
      mix(middle.y, 0, settled) + Math.sin(time * 0.9) * 4 * calm,
      mix(hitZ, 0, settled),
    );
    holder.rotation.set(
      tilt.y * 0.34 * calm + Math.sin(since * 21) * decay * 0.07,
      tilt.x * 0.52 * calm + Math.sin(since * 17) * decay * 0.1,
      0,
    );
    model.board.uniforms.uCharge.value = decay * 1.2;
    model.glow.color.setScalar(0.96 + decay * 1.8);
    bloom.strength = BLOOM + decay * 0.6;
    circuits.uniforms.uFront.value = Math.min(FULLY_CHARGED, since * INTRO.electricity);
    circuits.uniforms.uEnergy.value = Math.exp(-since * 0.95) * 1.5;

    const shake = INTRO.shake * Math.exp(-since * 6);
    camera.position.x = Math.sin(since * 71) * shake;
    camera.position.y = Math.cos(since * 83) * shake;
    impact.uniforms.uRing.value = since * 1.7;
    impact.uniforms.uForce.value = Math.exp(-since * 3.2);
    impact.uniforms.uFlash.value = INTRO.flash * Math.exp(-since * 9);

    if (since < SPARK_SECONDS) sparks.burst(since);
    lightning.power.value = clamp(1 - since / LIGHTNING_SECONDS) ** 1.3;
    const shown = (Math.floor(since * 14) * 5) % lightning.meshes.length;
    lightning.meshes.forEach((mesh, i) => {
      mesh.visible = since < LIGHTNING_SECONDS && i === shown;
      mesh.position.set(holder.position.x, holder.position.y, 0);
    });
  }

  let drawn = false;
  let textShown = !options.playIntro;
  function draw(delta: number) {
    time += delta;
    since += delta;
    const follow = 1 - Math.exp(-delta * 5);
    tilt.lerp(pointer, follow);
    model.board.uniforms.uTime.value = circuits.uniforms.uTime.value = time;
    model.board.uniforms.uTilt.value.copy(tilt);
    holder.scale.setScalar(crestSize / CREST_UNITS);
    // At the hit the shield fills the height of the window.
    const hitZ = distance * (1 - (crestSize * 0.875) / (windowHeight * 1.12));
    impact.enabled = since >= 0 && since < 2;
    sparks.lines.visible = since < SPARK_SECONDS;
    if (since < 0) approach(hitZ);
    else strike(hitZ);
    composer.render();

    if (!drawn) {
      drawn = true;
      options.onFirstFrame();
    }
    if (!textShown && since > INTRO.textDelay) {
      textShown = true;
      options.onText();
    }
  }

  let request = 0;
  let last = 0;
  let slow = 0;
  let onScreen = true;
  let disposed = false;
  const onTouch = matchMedia(TOUCH_QUERY).matches;
  function loop(now: number) {
    request = requestAnimationFrame(loop);
    if (onTouch && since > CALM_AFTER && now - last < CALM_MS) return;
    const delta = (now - last) / 1000;
    last = now;
    slow = delta > SLOW_FRAME ? slow + Math.min(delta, LONGEST_FRAME) : 0;
    if (slow >= SLOW_SECONDS) return options.onFail();
    draw(clamp(delta, 0, 0.05));
  }
  function run() {
    cancelAnimationFrame(request);
    if (disposed || !onScreen || document.hidden) return;
    last = performance.now();
    slow = 0;
    request = requestAnimationFrame(loop);
  }

  const resize = new ResizeObserver(layout);
  const visibility = new IntersectionObserver((entries) => {
    // The newest word counts: two can arrive together when the page is busy.
    onScreen = entries.at(-1)!.isIntersecting;
    // Scrolled away during the intro: the rest of the page shouldn't wait for it.
    if (!onScreen) options.onText();
    run();
  });

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(request);
    resize.disconnect();
    visibility.disconnect();
    document.removeEventListener("visibilitychange", run);
    removeEventListener("pointermove", onPointer);
    canvas.removeEventListener("webglcontextlost", options.onFail);
    disposeTree(scene);
    boardTexture.dispose();
    reflections.dispose();
    bloom.dispose();
    composer.dispose();
    renderer.dispose();
  }

  layout();
  // Build every shader now, so the first frames of the approach don't stutter.
  lightning.meshes[0].visible = true;
  await renderer.compileAsync(scene, camera);
  lightning.meshes[0].visible = false;

  resize.observe(canvas);
  resize.observe(place);
  visibility.observe(canvas);
  document.addEventListener("visibilitychange", run);
  addEventListener("pointermove", onPointer, { passive: true });
  canvas.addEventListener("webglcontextlost", options.onFail);
  run();

  return {
    dispose,
    skip: () => {
      if (textShown) return;
      textShown = true;
      since = INTRO.recoil + FULLY_CHARGED / INTRO.electricity;
    },
  };
}
