"use client";

import { useEffect } from "react";

/**
 * Goes to the part of the page that the address names, once it is there: some parts arrive after the page itself.
 * With "forget" the address then loses that name, so a refresh starts at the top again, with the homepage's opening.
 */
export function Arrive({ forget = false }: { forget?: boolean }) {
  useEffect(() => {
    const target = document.getElementById(location.hash.slice(1));
    if (!target) return;
    target.scrollIntoView({ behavior: "instant" });
    if (forget) history.replaceState(history.state, "", location.pathname + location.search);
  }, [forget]);
  return null;
}
