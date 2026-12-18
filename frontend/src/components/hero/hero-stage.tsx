"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { endIntro, introIsPlaying, LIVE_QUERY, skipsIntro } from "./intro";
import type { HeroScene } from "./scene";

/**
 * Without a working graphics card the browser would draw the scene with the processor, and freeze the page for
 * many seconds. Asking for a context that refuses to do that tells the two apart, before any 3D code is downloaded.
 * Some old phones have one that can't draw the scene's light, and would show nothing.
 */
function hasGraphicsCard(): boolean {
  const context = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  const drawsLight = context?.getExtension("EXT_color_buffer_float") ?? context?.getExtension("EXT_color_buffer_half_float");
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!drawsLight;
}

/**
 * Holds the still crest, and puts the live one in its place where the device suits it.
 * The 3D code is only downloaded in that case.
 */
export function HeroStage({ children, skipLabel }: { children: ReactNode; skipLabel: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const placeRef = useRef<HTMLDivElement>(null);
  const skipRef = useRef<() => void>(endIntro);

  useEffect(() => {
    const root = document.documentElement;
    const place = placeRef.current;
    const query = matchMedia(LIVE_QUERY);
    let scene: HeroScene | undefined;
    let attempt = 0;

    const release = () => {
      attempt++;
      scene?.dispose();
      scene = undefined;
      delete root.dataset.live;
    };
    const stop = () => {
      release();
      endIntro();
    };

    const start = async () => {
      // "still" is set before the first paint, on phones that are saving data: intro.ts
      if ("still" in root.dataset || !hasGraphicsCard()) return stop();
      const own = ++attempt;
      try {
        const { createHeroScene } = await import("./scene");
        if (own !== attempt || !canvasRef.current || !place) return;
        const created = await createHeroScene({
          canvas: canvasRef.current,
          place,
          playIntro: introIsPlaying(),
          onFirstFrame: () => (root.dataset.live = ""),
          onText: endIntro,
          onFail: stop,
        });
        if (own !== attempt) return created.dispose();
        scene = created;
        // Skipped while it was loading.
        if (!introIsPlaying()) scene.skip();
      } catch {
        // No WebGL, or the download failed: the still version stays.
        if (own === attempt) stop();
      }
    };

    const skip = () => {
      scene?.skip();
      endIntro();
    };
    skipRef.current = skip;

    const onChange = () => (query.matches ? void start() : stop());
    query.addEventListener("change", onChange);
    const onKey = (event: KeyboardEvent) => skipsIntro(event) && skip();
    addEventListener("keydown", onKey);
    addEventListener("wheel", skip, { passive: true });
    addEventListener("touchmove", skip, { passive: true });
    if (query.matches) void start();

    return () => {
      query.removeEventListener("change", onChange);
      removeEventListener("keydown", onKey);
      removeEventListener("wheel", skip);
      removeEventListener("touchmove", skip);
      release();
      // Leaving the page ends the intro. In development React also unmounts once and comes straight back.
      setTimeout(() => place?.isConnected || endIntro());
    };
  }, []);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden className="live-canvas pointer-events-none absolute inset-0 h-full w-full" />
      {/* On lower windows a little smaller, so what is under it stays above the footer. */}
      <div ref={placeRef} className="relative size-[min(44svh,26rem)] max-w-full md:[@media(min-height:46rem)]:size-[min(44svh,26rem,100svh-26rem)] md:[@media(34rem<=height<46rem)]:size-[min(44svh,100svh-22rem)]">
        {children}
      </div>
      <button
        type="button"
        onClick={() => skipRef.current()}
        className="skip-intro absolute right-8 bottom-8 z-30 px-3 py-2 text-sm text-ivory/85 hover:text-amber"
      >
        {skipLabel}
      </button>
    </>
  );
}
