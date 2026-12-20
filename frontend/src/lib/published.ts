import { connection } from "next/server";
import { backendUrl } from "./backend";

/** Asks the API for a page's data, or returns null while there is nothing to show. Read on every visit, so changes show at once. */
export async function getPublic<T>(path: string, search = ""): Promise<T | null> {
  await connection();
  const response = await fetch(backendUrl(`/api/${path}`, search), { signal: AbortSignal.timeout(8000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The API answered ${response.status} for ${path}`);
  return (await response.json()) as T;
}
