"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { INTRO } from "@/components/hero/intro";
import { en } from "@/content/en";

const { notice } = en.privacy;

/** After the opening has shown the page: until the crest has settled, and a second more. */
export const AFTER_INTRO_MS = (INTRO.recoil - INTRO.textDelay + 1) * 1000;
/** Without an opening: once the page has been seen for a moment. */
export const WITHOUT_INTRO_MS = 1000;

const PAGE = "/privacy";

/**
 * A short notice about counting visits, in the corner over the footer. It waits for the crest's opening animation,
 * and never shows on the privacy page, which says it all. That it was closed is remembered here and nowhere else:
 * nothing is stored on the device, so it stays closed between pages and comes back after a refresh.
 */
export function PrivacyNotice() {
  const pathname = usePathname();
  const [due, setDue] = useState(false);
  const [closed, setClosed] = useState(false);
  // Whoever opens the privacy page has read more than the notice says.
  if (pathname === PAGE && !closed) setClosed(true);

  useEffect(() => {
    const root = document.documentElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const showIn = (ms: number) => (timer = setTimeout(() => setDue(true), ms));
    // The opening ends by itself, when it is skipped, or when it can't load. All of them say so on the page.
    const opening = new MutationObserver(() => {
      if (root.dataset.intro === "play") return;
      opening.disconnect();
      showIn(AFTER_INTRO_MS);
    });
    if (root.dataset.intro === "play") opening.observe(root, { attributes: true, attributeFilter: ["data-intro"] });
    else showIn(root.dataset.intro === "done" ? AFTER_INTRO_MS : WITHOUT_INTRO_MS);
    return () => {
      opening.disconnect();
      clearTimeout(timer);
    };
  }, []);

  const open = due && !closed;
  useEffect(() => {
    if (!open) return;
    // Not while a window of the page is open: Escape closes that one.
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !document.querySelector("dialog[open]") && setClosed(true);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const close = () => setClosed(true);
  return (
    <aside
      aria-labelledby="privacy-notice-title"
      className="privacy-notice fixed right-2.5 bottom-2.5 left-2.5 z-30 rounded-xl border border-gold/50 bg-[linear-gradient(160deg,#1a1814,#111113_60%)] px-3.5 pt-[11px] pb-2.5 text-[13px] leading-[1.4] shadow-[0_14px_44px_rgb(0_0_0/0.65)] sm:right-4 sm:left-auto sm:w-[318px] sm:px-4 sm:pt-3.5 sm:pb-3 sm:leading-[1.45]"
    >
      <p id="privacy-notice-title" className="flex items-center gap-2.5 font-display text-[15px] leading-tight font-semibold sm:text-base">
        <ShieldCheck aria-hidden size={20} strokeWidth={1.75} className="shrink-0 text-amber" />
        {notice.title}
      </p>
      <p className="mt-1 text-ivory/80 sm:mt-[5px]">{notice.text}</p>
      <div className="mt-1.5 flex items-center justify-between gap-4 sm:mt-2">
        {/* Both are larger to press than they look, without making the notice taller. The font sits high in its line, so the button has more room above its words than below. */}
        <Link href={PAGE} onClick={close} className="relative text-amber underline underline-offset-[3px] after:absolute after:-inset-x-2 after:-inset-y-2.5 hover:text-hot">
          {notice.more}
        </Link>
        <button
          type="button"
          onClick={close}
          className="relative rounded-lg border border-gold px-4 pt-1.5 pb-0.5 text-amber transition-colors after:absolute after:-inset-x-2 after:-inset-y-2 hover:border-amber hover:bg-amber hover:text-ink"
        >
          {notice.close}
        </button>
      </div>
    </aside>
  );
}
