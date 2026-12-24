import { cacheLife } from "next/cache";
import { backendUrl } from "./backend";

const lastAnswers = new Map<string, unknown>();

/**
 * Asks the API now and then for what it collects from GitHub and LeetCode. The answer is kept for half a minute, so pages
 * stay as fast as if it were part of them. If the API doesn't answer, its last answer still counts; null while there is none.
 */
export async function getRemembered<T>(path: string): Promise<T | null> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 30, expire: 3600 });
  try {
    const response = await fetch(backendUrl(`/api/${path}`), { signal: AbortSignal.timeout(3000) });
    if (response.ok) lastAnswers.set(path, await response.json());
    else if (response.status === 404) lastAnswers.delete(path);
  } catch {
    // While the site is being built there is no API yet. It is asked again soon.
    cacheLife({ stale: 30, revalidate: 5, expire: 3600 });
  }
  return (lastAnswers.get(path) as T | undefined) ?? null;
}
