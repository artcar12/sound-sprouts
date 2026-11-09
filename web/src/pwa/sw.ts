import { answerMedia } from "./mediaRoute";
import {
  INDEX_URL,
  MEDIA_CACHE,
  type PrecacheEntry,
  precacheKey,
  routeFor,
  SHELL_PREFIX,
  shellCacheName,
} from "./rules";

/**
 * The service worker (SPEC 19.1). Built by plugin.ts into dist/sw.js as one IIFE file, with
 * the precache list and version inlined through `define`. The routing decisions live in
 * rules.ts; this file only wires them to the Cache Storage and fetch events. No Workbox.
 */

declare const __SS_PRECACHE__: PrecacheEntry[];
declare const __SS_VERSION__: string;

// The worker globals the DOM lib does not declare, just as much as used here.
type ExtendableEvent = Event & { waitUntil(p: Promise<unknown>): void };
type FetchEvent = ExtendableEvent & { request: Request; respondWith(r: Promise<Response>): void };
type MessageEvent = ExtendableEvent & { data: unknown };
type WorkerScope = {
  location: Location;
  caches: CacheStorage;
  clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: "install" | "activate", fn: (e: ExtendableEvent) => void): void;
  addEventListener(type: "fetch", fn: (e: FetchEvent) => void): void;
  addEventListener(type: "message", fn: (e: MessageEvent) => void): void;
};

const scope = self as unknown as WorkerScope;
const MANIFEST = __SS_PRECACHE__;
const SHELL = shellCacheName(__SS_VERSION__);
const KEYS = new Map(MANIFEST.map((e) => [e.url, precacheKey(e)]));
const PRECACHED = new Set(KEYS.keys());

scope.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await scope.caches.open(SHELL);
      await Promise.all(
        MANIFEST.map(async (entry) => {
          const key = precacheKey(entry);
          // Same file and revision in an older version's cache: copy it, don't download it.
          const known = await scope.caches.match(key);
          if (known) return cache.put(key, known);
          const response = await fetch(entry.url, { cache: "reload", credentials: "same-origin" });
          if (!response.ok) throw new Error(`precache ${entry.url}: ${response.status}`);
          return cache.put(key, response);
        }),
      );
      // A first install has no older version to wait for; an update waits for SKIP_WAITING.
    })(),
  );
});

scope.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await scope.caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(SHELL_PREFIX) && n !== SHELL).map((n) => scope.caches.delete(n)));
      await scope.clients.claim();
    })(),
  );
});

scope.addEventListener("message", (event) => {
  const type = (event.data as { type?: unknown } | null)?.type;
  if (type === "SKIP_WAITING") void scope.skipWaiting();
  if (type === "CLEAR_MEDIA") event.waitUntil(scope.caches.delete(MEDIA_CACHE));
});

async function fromShell(url: string, request: Request): Promise<Response> {
  const key = KEYS.get(url);
  const cached = key ? await (await scope.caches.open(SHELL)).match(key) : undefined;
  return cached ?? fetch(request);
}

/** Household media (mediaRoute.ts): network first past the HTTP cache, `ss-media` offline. */
function media(request: Request): Promise<Response> {
  return answerMedia(request, { open: () => scope.caches.open(MEDIA_CACHE), fetch: (r, init) => fetch(r, init) });
}

scope.addEventListener("fetch", (event) => {
  const request = event.request;
  const route = routeFor(
    { method: request.method, url: request.url, mode: request.mode },
    scope.location.origin,
    PRECACHED,
  );
  if (route === "network") return;
  if (route === "media") event.respondWith(media(request));
  else if (route === "app-shell") event.respondWith(fromShell(INDEX_URL, request));
  else event.respondWith(fromShell(new URL(request.url).pathname, request));
});
