import { NextResponse, type NextRequest } from "next/server";
import { backendUrl } from "@/lib/backend";
import { isPhone } from "@/lib/phone";

/** Browsers only ever talk to this site; /api calls are passed on to the backend. */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // Admin is for a computer. Its page says so on a phone, and its API doesn't answer one.
  if (pathname.startsWith("/api/admin/") && isPhone(request.headers.get("user-agent"))) return new NextResponse(null, { status: 403 });
  if (pathname.startsWith("/api/")) return NextResponse.rewrite(backendUrl(pathname, search));

  // Browsers ask again each time, so a change made in Admin shows on the next visit.
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-cache");
  return response;
}

// Pages, but not Next.js's own files, Admin, or anything with a file extension.
export const config = { matcher: ["/api/:path*", "/((?!api/|_next/|admin|.*\\.[a-z0-9]+$).*)"] };
