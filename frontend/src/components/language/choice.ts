import { isLanguage, LANGUAGE_COOKIE, type Language } from "@/content/languages";

const A_YEAR = 365 * 24 * 60 * 60;

export function chosenLanguage(): Language | undefined {
  const value = document.cookie.match(new RegExp(`(?:^|; )${LANGUAGE_COOKIE}=([a-z]+)`))?.[1];
  return isLanguage(value) ? value : undefined;
}

/** Remembers the choice on this device. It is the only thing the site ever stores there. */
export function rememberLanguage(language: Language) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LANGUAGE_COOKIE}=${language}; Path=/; Max-Age=${A_YEAR}; SameSite=Lax${secure}`;
}

/** Shows the same page in another language. A full load, because everything on it changes, down to the fonts. */
export function switchTo(language: Language) {
  rememberLanguage(language);
  location.assign(location.pathname);
}

/** Counts that a language was wanted which the site doesn't have. */
export function askFor(language: string, chosen: boolean) {
  void fetch("/api/languages/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language, chosen }),
    keepalive: true,
  }).catch(() => {
    // The visitor was already told. There's nothing more they could do.
  });
}
