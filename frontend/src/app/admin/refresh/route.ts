import { revalidateTag } from "next/cache";
import { backendUrl } from "@/lib/backend";
import { CHANGED_IN_ADMIN } from "@/lib/remembered";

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
  revalidateTag(CHANGED_IN_ADMIN, { expire: 0 });
  return new Response(null, { status: 204 });
}
