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

/** Everyone who hasn't asked for less motion. The others get the still version. */
export const LIVE_QUERY = "(prefers-reduced-motion: no-preference)";
/** Phones and tablets: on a battery, and often on mobile data. */
export const TOUCH_QUERY = "(pointer: coarse)";

/** Whether a phone's connection is too slow for the 3D code, or its owner is saving data. Only some browsers tell. */
const SAVES_DATA = `(({ saveData, effectiveType = "4g" } = {}) => saveData || effectiveType !== "4g")(navigator.connection)`;

/** If the scene hasn't taken over by now, the page shows itself anyway. */
const FAILSAFE_MS = 7000;
/** On a phone the opening has to have started by now. Otherwise the page comes first, and the crest comes alive later. */
const TOUCH_START_MS = 4000;

/** Keys that may still be held down from refreshing the page. They don't count as skipping. */
const REFRESH_KEYS = "^(Control|Shift|Alt|Meta|F5)$";

/** Any other key skips, so nobody tabs through links they can't see yet. */
export const skipsIntro = (event: KeyboardEvent) => !event.repeat && !new RegExp(REFRESH_KEYS).test(event.key);

/**
 * Runs before the first paint, so the crest doesn't flash up and vanish. It plays when someone arrives at the
 * site and every time they refresh, but not when moving between pages here or on back and forward.
 * Nothing is stored on the visitor's device to decide that.
 */
export const introScript = `(() => {
  const root = document.documentElement;
  const type = performance.getEntriesByType("navigation")[0]?.type;
  const arrived = type === "navigate" && !document.referrer.startsWith(location.origin + "/");
  const onTouch = matchMedia("${TOUCH_QUERY}").matches;
  if (onTouch && ${SAVES_DATA}) return void (root.dataset.still = "");
  if (!(arrived || type === "reload") || location.hash || !matchMedia("${LIVE_QUERY}").matches) return;
  root.dataset.intro = "play";
  // While a refreshed page loads, the browser returns to where the visitor had scrolled, out of sight of the
  // animation. Stay at the top instead, until it has loaded or the visitor scrolls. Skipping isn't scrolling.
  const stayOnTop = () => scrollTo({ top: 0, behavior: "instant" });
  const letGo = () => removeEventListener("scroll", stayOnTop);
  addEventListener("scroll", stayOnTop);
  addEventListener("load", () => setTimeout(letGo, 300));
  addEventListener("pointerdown", letGo, { once: true });
  const end = () => {
    if (root.dataset.intro === "play") root.dataset.intro = "done";
  };
  setTimeout(end, ${FAILSAFE_MS});
  if (onTouch) setTimeout(() => "live" in root.dataset || end(), ${TOUCH_START_MS});
  // Skipping works from the first frame, before the rest of the page's code has loaded.
  addEventListener("keydown", (event) => {
    if (event.repeat || /${REFRESH_KEYS}/.test(event.key)) return;
    if (event.key !== "Escape") letGo();
    end();
  });
  for (const move of ["wheel", "touchmove"]) addEventListener(move, () => (letGo(), end()), { once: true, passive: true });
  addEventListener("click", (event) => event.target.closest(".skip-intro") && end());
})()`;

export const introIsPlaying = () => document.documentElement.dataset.intro === "play";

export function endIntro() {
  if (introIsPlaying()) document.documentElement.dataset.intro = "done";
}
