import { useSyncExternalStore } from "react";

import { isRaterPath, MEDIA_CACHE } from "./rules";

/**
 * Service worker registration and the update flow (SPEC 19.1). A new version installs in the
 * background and waits; `updateReady()` turns true and parent mode offers a reload. Only the
 * tab that asked for it reloads (`applyUpdate`), so a kid-mode tab in the middle of a session
 * keeps running the version it loaded. Registered only in production builds (main.tsx) and
 * never on a rater link's page.
 */

export const UPDATE_CHECK_MS = 60 * 60 * 1000;

let waiting: ServiceWorker | null = null;
let reloadRequested = false;
const listeners = new Set<() => void>();

function setWaiting(worker: ServiceWorker | null): void {
  waiting = worker;
  listeners.forEach((fn) => fn());
}

export function updateReady(): boolean {
  return waiting !== null;
}

export function subscribeUpdate(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribeUpdate, updateReady, () => false);
}

/** Let the waiting version take over; this tab reloads when it has. */
export function applyUpdate(): void {
  if (!waiting) return;
  reloadRequested = true;
  waiting.postMessage({ type: "SKIP_WAITING" });
}

type Env = {
  container?: ServiceWorkerContainer | undefined;
  location?: Pick<Location, "pathname" | "reload">;
  document?: Pick<Document, "addEventListener" | "visibilityState">;
};

export async function registerServiceWorker(env: Env = {}): Promise<ServiceWorkerRegistration | null> {
  const container = env.container ?? globalThis.navigator?.serviceWorker;
  const location = env.location ?? globalThis.location;
  const doc = env.document ?? globalThis.document;
  if (!container || !location || isRaterPath(location.pathname)) return null;

  const registration = await container.register("/sw.js", { scope: "/", updateViaCache: "none" });
  // An update that finished installing before this page loaded.
  if (registration.waiting && container.controller) setWaiting(registration.waiting);
  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;
    worker?.addEventListener("statechange", () => {
      // With no controller this is the first install: nothing to replace, nothing to offer.
      if (worker.state === "installed" && container.controller) setWaiting(worker);
    });
  });
  container.addEventListener("controllerchange", () => {
    if (!reloadRequested) return;
    reloadRequested = false;
    setWaiting(null);
    location.reload();
  });
  const check = () => void registration.update().catch(() => undefined);
  doc?.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "visible") check();
  });
  setInterval(check, UPDATE_CHECK_MS);
  return registration;
}

/** Delete the household media cache (sign-out, an expired login; SPEC 18). */
export async function clearMediaCache(): Promise<void> {
  try {
    await globalThis.caches?.delete(MEDIA_CACHE);
  } catch {
    // Cache Storage unavailable (private mode, an old browser): nothing was stored.
  }
}

/** For tests. */
export function resetUpdateForTests(): void {
  waiting = null;
  reloadRequested = false;
  listeners.clear();
}
