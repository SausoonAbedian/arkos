import { NextResponse, type NextRequest } from "next/server";
import { backendUrl } from "@/lib/backend";

/** Browsers only ever talk to this site; /api calls are passed on to the backend. */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  return NextResponse.rewrite(backendUrl(pathname, search));
}

export const config = { matcher: "/api/:path*" };
