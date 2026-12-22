import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { backendUrl } from "@/lib/backend";
import { CHANGED_IN_ADMIN } from "@/lib/remembered";

/** A page can take this long to build: it waits up to three seconds for the API. */
const LONGEST_BUILD_MS = 4000;

const clear = () => revalidateTag(CHANGED_IN_ADMIN, { expire: 0 });

/**
 * Admin calls this after saving, so the next visitor gets the new version rather than the one kept for speed.
 * The API decides whether it's really the admin, like for everything else in Admin.
 */
export async function POST(request: Request) {
  const session = await fetch(backendUrl("/api/admin/session"), {
    headers: { Cookie: request.headers.get("Cookie") ?? "", "X-Arkos-Admin": request.headers.get("X-Arkos-Admin") ?? "" },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => undefined);
  if (!session?.ok) return new Response(null, { status: session ? 401 : 503 });
  clear();
  // A page that was being built during the save may hold the old version, and is kept as a new one once it is done. So once more.
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, LONGEST_BUILD_MS));
    clear();
  });
  return new Response(null, { status: 204 });
}
