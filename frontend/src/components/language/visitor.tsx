"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

/** country: where the visitor seems to be. languages: what the site is offered in. */
type Visitor = { country: string; languages: string[] };

const VisitorContext = createContext<Visitor | undefined>(undefined);
export const useVisitor = () => useContext(VisitorContext);

/**
 * Tells the API that a page was opened, and learns where the visitor is and which languages there are. It sends the
 * page's address and whether the screen is a touch screen, nothing else, and the API only adds one to a total.
 * Counting here rather than on the server leaves out pages that were only loaded ahead in case someone opens them.
 */
export function VisitorProvider({ children }: { children: ReactNode }) {
  const page = usePathname();
  const counted = useRef<string>(undefined);
  const [visitor, setVisitor] = useState<Visitor>();
  useEffect(() => {
    if (counted.current === page) return;
    counted.current = page;
    fetch("/api/visits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page, touchScreen: navigator.maxTouchPoints > 1 }),
      keepalive: true,
    })
      .then(async (response) => response.ok && setVisitor((await response.json()) as Visitor))
      .catch(() => {
        // A missed count isn't worth bothering anyone about.
      });
  }, [page]);
  return <VisitorContext value={visitor}>{children}</VisitorContext>;
}
