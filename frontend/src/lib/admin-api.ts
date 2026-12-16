/** Why a request to the admin API failed. */
export class AdminError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter?: number,
  ) {
    super(`The admin API answered ${status}`);
  }
}

/** Every admin request goes through here: the API refuses any that lack this header. */
export async function adminFetch<T = void>(path: string, init?: { method?: string; json?: unknown; body?: BodyInit }): Promise<T> {
  const response = await fetch(`/api/admin${path}`, {
    method: init?.method ?? (init ? "POST" : "GET"),
    headers: {
      "X-Arkos-Admin": "1",
      ...(init?.json !== undefined && { "Content-Type": "application/json" }),
    },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  }).catch(() => {
    throw new AdminError(0);
  });
  if (!response.ok) throw new AdminError(response.status, Number(response.headers.get("Retry-After")) || undefined);
  return (response.headers.get("Content-Type")?.includes("json") ? await response.json() : undefined) as T;
}
