import createClient, { type Middleware } from "openapi-fetch";

import { localMediaUrl } from "../offline/media";
import type { paths } from "./schema";

let onUnauthorized: (() => void) | null = null;

/** The auth provider registers here so any 401 (an expired or revoked login) returns to login. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

/** Show the login screen now (the sync indicator's Sign in button after a paused sync). */
export function requireSignIn(): void {
  onUnauthorized?.();
}

const unauthorized: Middleware = {
  onResponse({ request, response }) {
    // A wrong password on the login form is a 401 too; that one is the form's to show.
    if (response.status === 401 && !new URL(request.url).pathname.endsWith("/api/auth/login")) {
      onUnauthorized?.();
    }
    return undefined;
  },
};

/**
 * Typed API client. Paths and bodies come from the generated schema.d.ts (`make types`).
 * The backend refuses state-changing requests without X-Requested-With (CSRF, SPEC 18).
 * The base URL is the page origin (absolute, so Request works outside a browser too), and
 * fetch is looked up per call so tests can stub it.
 */
function makeClient() {
  return createClient<paths>({
    baseUrl: globalThis.location?.origin ?? "",
    headers: { "X-Requested-With": "sound-sprouts" },
    fetch: (request: Request) => globalThis.fetch(request),
    credentials: "same-origin",
  });
}

export const api = makeClient();
api.use(unauthorized);

/**
 * The same client without the 401 handler, for background delivery of practice attempts
 * (kid/attemptQueue.ts, kid/outbox.ts; SPEC 19.1). A sync that meets an expired login pauses
 * and says so in the sync indicator; it never swaps the child's screen for the login form.
 */
export const syncApi = makeClient();

/**
 * URL of a stored file (picture, recording); served only through the guarded media endpoint.
 * During a practice session the session's files are copied into memory at the start, and this
 * returns that copy's object URL, so practice keeps working offline (offline/media.ts).
 */
export function mediaUrl(key: string): string {
  return localMediaUrl(key) ?? mediaPath(key);
}

export function mediaPath(key: string): string {
  return `/api/media/${encodeURIComponent(key)}`;
}
