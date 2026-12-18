/**
 * Brings the homepage to one of its cards. The address stays as it is: with a card in it, a refresh would go there
 * instead of playing the opening.
 */
export function goToCard(card: Element) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ behavior: calm ? "instant" : "smooth" });
}
