/** Why a request to the admin API failed. Status 0 means it never answered. `reason` is what it says to the person, if anything. */
export class AdminError extends Error {
  constructor(
    readonly status: number,
    readonly reason?: string,
  ) {
    super(`The admin API answered ${status}`);
  }
}

type Options = { method?: string; json?: unknown };

/** Every admin request goes through here: the API refuses any that lack this header. */
async function send(path: string, options?: Options): Promise<Response> {
  const response = await fetch(`/api/admin${path}`, {
    method: options?.method ?? (options ? "POST" : "GET"),
    headers: {
      "X-Arkos-Admin": "1",
      ...(options?.json !== undefined && { "Content-Type": "application/json" }),
    },
    body: options?.json !== undefined ? JSON.stringify(options.json) : undefined,
    cache: "no-store",
  }).catch(() => {
    throw new AdminError(0);
  });
  if (response.ok) return response;
  throw new AdminError(response.status, response.status === 422 ? ((await response.json()) as { message: string }).message : undefined);
}

export async function adminFetch<T = void>(path: string, options?: Options): Promise<T> {
  const response = await send(path, options);
  return (response.headers.get("Content-Type")?.includes("json") ? await response.json() : undefined) as T;
}

/** Hands a file from the admin API to the browser, to save under the name the API gives it. */
export async function downloadFile(path: string) {
  const response = await send(path);
  const name = response.headers.get("Content-Disposition")?.match(/filename\*=UTF-8''([^;]+)/)?.[1];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = name ? decodeURIComponent(name) : "arkos.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
