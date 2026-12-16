"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Tells the API that a page was opened. It sends the page's address and whether the screen is a touch screen,
 * nothing else, and the API only adds one to a total. Counting here rather than on the server leaves out pages
 * that were only loaded ahead in case someone opens them.
 */
export function VisitCounter() {
  const page = usePathname();
  const counted = useRef<string>(undefined);
  useEffect(() => {
    if (counted.current === page) return;
    counted.current = page;
    void fetch("/api/visits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page, touchScreen: navigator.maxTouchPoints > 1 }),
      keepalive: true,
    }).catch(() => {
      // A missed count isn't worth bothering anyone about.
    });
  }, [page]);
  return null;
}
