"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isLanguage, LANGUAGE_NAMES, languageOf, OFFERS, ownName } from "@/content/languages";
import { askFor, chosenLanguage, rememberLanguage, switchTo } from "./choice";
import { useText } from "./text-provider";
import { useVisitor } from "./visitor";

const never = () => () => {};

/** Whether the visitor came from outside, rather than refreshing or moving around here. */
function justArrived(): boolean {
  const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  return entry?.type === "navigate" && !document.referrer.startsWith(`${location.origin}/`);
}

/**
 * Offers the language of the visitor's country if the site has it, and apologizes once if it doesn't. Either answer
 * is remembered, so it's never asked again.
 */
export function LanguageOffer() {
  const { t, language } = useText();
  const visitor = useVisitor();
  const undecided = useSyncExternalStore(never, () => chosenLanguage() === undefined, () => false);
  const [closed, setClosed] = useState(false);
  const asked = useRef(false);

  const wanted = visitor && languageOf(visitor.country);
  const show = undecided && !closed && wanted !== undefined && wanted !== language;
  const offer = show && isLanguage(wanted) && visitor?.languages.includes(wanted) ? OFFERS[wanted] : undefined;

  const missing = show && !offer ? wanted : undefined;
  useEffect(() => {
    if (!missing || asked.current) return;
    asked.current = true;
    // Once per visit, not once per page.
    if (justArrived()) askFor(missing, false);
  }, [missing]);

  if (!show) return null;
  const stay = () => {
    rememberLanguage(language);
    setClosed(true);
  };
  return (
    <aside
      aria-label={t("language.title")}
      className="language-offer fixed bottom-4 left-4 z-40 max-w-[min(24rem,calc(100vw-2rem))] border border-gold/40 bg-ink p-5 shadow-2xl shadow-black"
    >
      {offer && isLanguage(wanted) ? (
        <>
          <p lang={wanted}>{offer.text}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button type="button" lang={wanted} onClick={() => switchTo(wanted)} className="cut-corners bg-linear-to-b from-hot to-amber px-4 py-2 font-medium text-ink [--cut:8px] hover:brightness-110">
              {offer.yes}
            </button>
            <button type="button" onClick={stay} className="hover:text-amber">
              {LANGUAGE_NAMES[language]}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>{t("language.sorry", { language: ownName(wanted) })}</p>
          <button type="button" onClick={stay} className="mt-4 border border-gold/40 px-4 py-2 hover:border-gold hover:text-amber">
            {t("language.close")}
          </button>
        </>
      )}
    </aside>
  );
}
