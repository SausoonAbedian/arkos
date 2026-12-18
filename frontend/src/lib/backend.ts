/**
 * Builds a backend address. BACKEND_URL is read on every call, so one image works in every environment.
 * Path and query are assigned, not resolved, so a path like "//evil.example" can't change the host.
 */
export function backendUrl(path: string, search = ""): URL {
  const url = new URL(process.env.BACKEND_URL ?? "http://localhost:5080");
  url.pathname = path;
  url.search = search;
  return url;
}
