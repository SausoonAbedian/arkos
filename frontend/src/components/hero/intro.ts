/** The opening animation's length and feel, in one place for tuning. Times are in seconds. */
export const INTRO = {
  approach: 1.45,
  /** From the impact until the crest has settled back. */
  recoil: 1.6,
  /** From the impact until the text appears. */
  textDelay: 0.75,
  shake: 26,
  flash: 1,
  /** How fast electricity travels along the circuits, in pixels per second. */
  electricity: 1500,
};

/** Wide screens with a mouse whose owner hasn't asked for less motion. Everyone else gets the still version. */
export const LIVE_QUERY = "(min-width: 64rem) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

/** If the scene hasn't taken over by now, the page shows itself anyway. */
const FAILSAFE_MS = 7000;

/**
 * Runs before the first paint, so the crest doesn't flash up and vanish. It plays when someone arrives at the
 * site, but not on a reload, on back and forward, or when coming from another page here. Nothing is stored
 * on the visitor's device to decide that.
 */
export const introScript = `(() => {
  const root = document.documentElement;
  const arrived = performance.getEntriesByType("navigation")[0]?.type === "navigate";
  const fromHere = document.referrer.startsWith(location.origin + "/");
  if (!arrived || fromHere || location.hash || !matchMedia("${LIVE_QUERY}").matches) return;
  root.dataset.intro = "play";
  const end = () => { if (root.dataset.intro === "play") root.dataset.intro = "done"; };
  setTimeout(end, ${FAILSAFE_MS});
  // Skipping works from the first frame, before the rest of the page's code has loaded.
  addEventListener("keydown", end, { once: true });
  addEventListener("wheel", end, { once: true, passive: true });
  addEventListener("click", (event) => event.target.closest(".skip-intro") && end());
})()`;

export const introIsPlaying = () => document.documentElement.dataset.intro === "play";

export function endIntro() {
  if (introIsPlaying()) document.documentElement.dataset.intro = "done";
}
