import { cacheLife, cacheTag } from "next/cache";
import { backendUrl } from "./backend";

/** Marks everything kept here, so a save in Admin can clear it. */
export const CHANGED_IN_ADMIN = "changed-in-admin";

const lastAnswers = new Map<string, unknown>();

/**
 * Asks the API for something changed in Admin now and then. The answer is kept for half a minute, so pages stay as
 * fast as if it were part of them. If the API doesn't answer, its last answer still counts.
 */
export async function getRemembered<T>(path: string, fallback: T): Promise<T> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 30, expire: 3600 });
  cacheTag(CHANGED_IN_ADMIN);
  try {
    const response = await fetch(backendUrl(`/api/${path}`), { signal: AbortSignal.timeout(3000) });
    if (response.ok) lastAnswers.set(path, await response.json());
    else if (response.status === 404) lastAnswers.delete(path);
  } catch {
    // While the site is being built there is no API yet. The fallback does, but not for long.
    cacheLife({ stale: 30, revalidate: 5, expire: 3600 });
  }
  return (lastAnswers.get(path) as T | undefined) ?? fallback;
}
