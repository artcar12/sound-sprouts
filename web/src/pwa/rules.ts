/**
 * What the service worker does with each request (SPEC 19.1). Pure functions, shared by
 * `sw.ts` and the unit tests, so the caching rules are tested without running a worker.
 *
 * Only same-origin GETs are ever answered by the worker:
 * - "precache": a file of the built app, from the shell cache.
 * - "app-shell": a navigation to an SPA route, answered with the cached index.html.
 * - "media": a household picture or recording, network first, cached for offline use.
 * - "network": everything else is left alone (the worker does not call respondWith):
 *   other methods and origins, /rate and /rate/* (rater links), every other /api path (JSON,
 *   the SLP summary PDF, auth, /api/rate), and media range requests.
 */

export type Route = "precache" | "app-shell" | "media" | "network";

export type RequestInfo = {
  method: string;
  url: string;
  /** Request.mode: "navigate" for a page load. */
  mode: string;
  /** A Range header was sent (Safari loads audio and video this way). */
  range: boolean;
};

export type PrecacheEntry = { url: string; revision: string };

export const SHELL_PREFIX = "ss-shell-";
export const MEDIA_CACHE = "ss-media";
export const MEDIA_MAX_ENTRIES = 300;
export const MEDIA_NETWORK_TIMEOUT_MS = 5_000;
export const INDEX_URL = "/index.html";

/** The household media route's exact shape (app/media.py KEY_RE: no slashes or dots). */
const MEDIA_PATH = /^\/api\/media\/[A-Za-z0-9_-]+$/;

export function shellCacheName(version: string): string {
  return `${SHELL_PREFIX}${version}`;
}

/** The cache key of a precached file: its URL plus its revision, so caches can share files. */
export function precacheKey(entry: PrecacheEntry): string {
  return `${entry.url}?__rev=${entry.revision}`;
}

export function isRaterPath(pathname: string): boolean {
  return pathname === "/rate" || pathname.startsWith("/rate/") || pathname === "/api/rate" || pathname.startsWith("/api/rate/");
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/** A path whose last segment has an extension names a file, not an SPA route. */
function looksLikeFile(pathname: string): boolean {
  const last = pathname.split("/").pop() ?? "";
  return last.includes(".");
}

export function routeFor(request: RequestInfo, origin: string, precached: ReadonlySet<string>): Route {
  if (request.method !== "GET") return "network";
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return "network";
  }
  if (url.origin !== origin) return "network";
  const path = url.pathname;
  if (isRaterPath(path)) return "network";
  if (isApiPath(path)) {
    return MEDIA_PATH.test(path) && !url.search && !request.range ? "media" : "network";
  }
  if (request.mode === "navigate") return looksLikeFile(path) ? "network" : "app-shell";
  if (!url.search && precached.has(path)) return "precache";
  return "network";
}

/** A media response the worker may keep: a complete 200 that its sender allows to be stored. */
export function mayStore(response: { status: number; type?: string; headers: { get(name: string): string | null } }): boolean {
  if (response.status !== 200) return false;
  if (response.type && response.type !== "basic" && response.type !== "default") return false;
  const cache = (response.headers.get("cache-control") ?? "").toLowerCase();
  if (/(^|[,\s])no-store([,\s]|$)/.test(cache)) return false;
  if ((response.headers.get("vary") ?? "").trim() === "*") return false;
  return true;
}
