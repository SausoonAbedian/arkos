import { connection } from "next/server";
import { backendUrl } from "./backend";
import type { PageKey, PublicPage } from "./content";

/** What visitors see right now, or null while nothing has been published. Read on every visit, so publishing shows at once. */
export async function getPublished(key: PageKey): Promise<PublicPage | null> {
  await connection();
  const response = await fetch(backendUrl(`/api/content/${key}`), { signal: AbortSignal.timeout(8000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The API answered ${response.status} for ${key}`);
  return (await response.json()) as PublicPage;
}
