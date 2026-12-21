type Problem = { blockId: string | null; field: string; message: string };

/** Why a request to the admin API failed. Status 0 means it never answered. */
export class AdminError extends Error {
  constructor(
    readonly status: number,
    readonly problems: Problem[] = [],
  ) {
    super(`The admin API answered ${status}`);
  }
}

type Options = { method?: string; json?: unknown; body?: BodyInit };

/** Every admin request goes through here: the API refuses any that lack this header. */
async function send(path: string, options?: Options): Promise<Response> {
  const response = await fetch(`/api/admin${path}`, {
    method: options?.method ?? (options ? "POST" : "GET"),
    headers: {
      "X-Arkos-Admin": "1",
      ...(options?.json !== undefined && { "Content-Type": "application/json" }),
    },
    body: options?.json !== undefined ? JSON.stringify(options.json) : options?.body,
    cache: "no-store",
  }).catch(() => {
    throw new AdminError(0);
  });
  if (response.ok) return response;
  const details = response.status === 422 ? ((await response.json()) as { problems: Problem[] }) : undefined;
  throw new AdminError(response.status, details?.problems);
}

export async function adminFetch<T = void>(path: string, options?: Options): Promise<T> {
  const response = await send(path, options);
  return (response.headers.get("Content-Type")?.includes("json") ? await response.json() : undefined) as T;
}

/** Makes changes to the homepage show at once, and returns the words that say when visitors see them. */
export async function showChanges(): Promise<string> {
  const response = await fetch("/admin/refresh", { method: "POST", headers: { "X-Arkos-Admin": "1" } }).catch(() => undefined);
  // Pages check for changes by themselves too, only less often.
  return response?.ok ? "Visitors see it now." : "Visitors see it within a minute.";
}

/** A file from the admin API, kept in the browser. */
export async function adminBlob(path: string): Promise<Blob> {
  return (await send(path)).blob();
}

/** Hands a file to the browser to save under a name. */
export function saveFile(file: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Saves a file from the admin API, under the name the API gives it. */
export async function downloadFile(path: string) {
  const response = await send(path);
  const name = response.headers.get("Content-Disposition")?.match(/filename\*=UTF-8''([^;]+)/)?.[1];
  saveFile(await response.blob(), name ? decodeURIComponent(name) : "resume");
}
