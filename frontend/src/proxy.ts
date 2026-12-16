import { NextResponse, type NextRequest } from "next/server";
import { PAGES } from "@/components/site/pages";
import { DEFAULT_LANGUAGE, isLanguage, LANGUAGE_COOKIE, LANGUAGES_ON } from "@/content/languages";
import { backendUrl } from "@/lib/backend";

const ADDRESSES = new Set(["/", ...PAGES.map((page) => `/${page}`)]);

/**
 * Browsers only ever talk to this site, so /api calls are passed on to the backend. Pages have the same address in
 * every language: the visitor's choice decides which of the prepared versions they get.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) return NextResponse.rewrite(backendUrl(pathname, search));

  const [, first, ...rest] = pathname.split("/");
  const url = request.nextUrl.clone();
  if (isLanguage(first)) {
    url.pathname = `/${rest.join("/")}`;
    return NextResponse.redirect(url, 308);
  }

  const chosen = request.cookies.get(LANGUAGE_COOKIE)?.value;
  const language = LANGUAGES_ON && isLanguage(chosen) ? chosen : DEFAULT_LANGUAGE;
  const exists = ADDRESSES.has(pathname);
  url.pathname = `/${language}${!exists ? "/missing" : pathname === "/" ? "" : pathname}`;
  const response = NextResponse.rewrite(url);
  // The same address has a different answer for another choice, so browsers must ask again each time.
  response.headers.set("Cache-Control", "private, no-cache");
  return response;
}

// Not Next.js's own files, Admin, or anything with a file extension.
export const config = { matcher: ["/api/:path*", "/((?!api/|_next/|admin|.*\\.[a-z0-9]+$).*)"] };
