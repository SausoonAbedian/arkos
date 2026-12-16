import { backendUrl } from "./backend";

export type Status = { version: string; databaseReady: boolean };

/** Returns null when the backend can't be reached, so the page still renders. */
export async function getStatus(): Promise<Status | null> {
  try {
    const response = await fetch(backendUrl("/api/status"), { signal: AbortSignal.timeout(5000) });
    return response.ok ? ((await response.json()) as Status) : null;
  } catch {
    return null;
  }
}
