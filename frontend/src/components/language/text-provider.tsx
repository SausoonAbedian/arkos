"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { DEFAULT_LANGUAGE, type Language, type Words } from "@/content/languages";
import { makeText } from "@/content/text";

const TextContext = createContext(makeText(DEFAULT_LANGUAGE));

export function TextProvider({ language, changed, children }: { language: Language; changed?: Words; children: ReactNode }) {
  const text = useMemo(() => makeText(language, changed), [language, changed]);
  return <TextContext value={text}>{children}</TextContext>;
}

export const useText = () => useContext(TextContext);
