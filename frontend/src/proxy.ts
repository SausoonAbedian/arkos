import { NextResponse, type NextRequest } from "next/server";
import { backendUrl } from "@/lib/backend";

/** Browsers only ever talk to this site; /api calls are passed on to the backend. */
export function proxy(request: NextRequest) {
  return httpsOnly(answer(request));
}

function answer(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    // The address the browser really asked for, in place of anything a page wrote there itself. Staging's automatic
    // sign-in (AutomaticSignIn.cs) goes by it.
    const headers = new Headers(request.headers);
    headers.set("X-Arkos-Host", request.headers.get("host") ?? "");
    return NextResponse.rewrite(backendUrl(pathname, search), { request: { headers } });
  }

  // Browsers ask again each time, so a new version of the site shows on the next visit.
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-cache");
  return response;
}

/**
 * Tells browsers to use https for this site from now on, for as many seconds as HSTS_SECONDS says. A browser remembers
 * that for the whole site once any page or API answer has said it, and it can't be taken back before the time is over.
 * So it is read on every call: the site's settings decide, not the image. Without the setting, as on a development
 * machine, nothing is sent.
 */
function httpsOnly(response: NextResponse) {
  const seconds = Number(process.env.HSTS_SECONDS);
  if (Number.isInteger(seconds) && seconds > 0) response.headers.set("Strict-Transport-Security", `max-age=${seconds}`);
  return response;
}

// Pages, but not Next.js's own files, Admin, or anything with a file extension.
export const config = { matcher: ["/api/:path*", "/((?!api/|_next/|admin|.*\\.[a-z0-9]+$).*)"] };
