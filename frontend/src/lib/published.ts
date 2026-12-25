import { connection } from "next/server";
import { backendUrl } from "./backend";

const lastAnswers = new Map<string, unknown>();

/**
 * Asks the API for a page's data, or returns null while there is nothing to show. Read on every visit, so changes show at
 * once. If the API can't answer, as while its database is away, its last answer still counts.
 */
export async function getPublic<T>(path: string): Promise<T | null> {
  await connection();
  try {
    const response = await fetch(backendUrl(`/api/${path}`), { signal: AbortSignal.timeout(8000) });
    if (response.ok) lastAnswers.set(path, await response.json());
    else if (response.status === 404) lastAnswers.delete(path);
    else throw new Error(`The API answered ${response.status} for ${path}`);
  } catch (error) {
    if (!lastAnswers.has(path)) throw error;
    console.error(error);
  }
  return (lastAnswers.get(path) as T | undefined) ?? null;
}
