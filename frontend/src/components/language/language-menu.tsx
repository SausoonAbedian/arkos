"use client";

import { useEffect, useId, useRef, useState } from "react";
import { isLanguage, LANGUAGE_NAMES, LANGUAGES, OTHER_LANGUAGES, ownName } from "@/content/languages";
import { askFor, switchTo } from "./choice";
import { useText } from "./text-provider";
import { useVisitor } from "./visitor";

export function LanguageMenu() {
  const { t, language } = useText();
  const visitor = useVisitor();
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState<string>();
  const offered = [...new Set([language, ...(visitor?.languages ?? []).filter(isLanguage)])].sort();
  // One that isn't switched on yet can be asked for like any other.
  const others = [...OTHER_LANGUAGES, ...LANGUAGES.filter((code) => !offered.includes(code))];

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => !menu.current?.contains(event.target as Node) && setOpen(false);
    addEventListener("pointerdown", onPointer);
    return () => removeEventListener("pointerdown", onPointer);
  }, [open]);

  return (
    <div
      ref={menu}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // Only this menu closes, not the one around it.
        event.stopPropagation();
        setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={t("language.label", { language: LANGUAGE_NAMES[language] })}
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 p-2 text-sm text-ivory/85 hover:text-amber"
      >
        <svg aria-hidden viewBox="0 0 20 20" className="size-4.5 stroke-gold" fill="none" strokeWidth="1.4">
          <circle cx="10" cy="10" r="8" />
          <path d="M2 10h16M10 2c5 5 5 11 0 16M10 2c-5 5-5 11 0 16" />
        </svg>
        <span aria-hidden className="uppercase">
          {language}
        </span>
      </button>
      <div id={id} hidden={!open} className="z-30 border border-gold/30 bg-ink p-5 text-left shadow-2xl shadow-black max-md:fixed max-md:inset-x-4 max-md:top-16 md:absolute md:top-full md:right-0 md:mt-2 md:w-72">
        <p className="text-sm text-ash">{t("language.title")}</p>
        <ul className="mt-2">
          {offered.map((code) => (
            <li key={code}>
              <button
                type="button"
                lang={code}
                aria-current={code === language ? "true" : undefined}
                onClick={() => (code === language ? setOpen(false) : switchTo(code))}
                className={`w-full py-2 text-left text-lg hover:text-amber ${code === language ? "text-amber" : ""}`}
              >
                {LANGUAGE_NAMES[code]}
              </button>
            </li>
          ))}
        </ul>
        <label htmlFor={`${id}-others`} className="mt-4 block border-t border-gold/20 pt-4 text-sm text-ash">
          {t("language.others")}
        </label>
        <select
          id={`${id}-others`}
          value={missing ?? ""}
          onChange={(event) => {
            setMissing(event.target.value);
            askFor(event.target.value, true);
          }}
          className="mt-2 w-full border border-ivory/20 bg-board px-3 py-2.5 hover:border-gold/50"
        >
          <option value="" disabled>
            {t("language.choose")}
          </option>
          {/* The names come from the browser, so they are only worked out once the menu is used. */}
          {open &&
            others
              .map((code) => ({ code, name: ownName(code) }))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map(({ code, name }) => (
                <option key={code} value={code} lang={code}>
                  {name}
                </option>
              ))}
        </select>
        <p role="status" className="mt-3 text-sm empty:hidden">
          {missing && t("language.sorry", { language: ownName(missing) })}
        </p>
      </div>
    </div>
  );
}
