import createClient, { type Middleware } from "openapi-fetch";

import type { paths } from "./schema";

let onUnauthorized: (() => void) | null = null;

/** The auth provider registers here so any 401 (an expired or revoked login) returns to login. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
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
export const api = createClient<paths>({
  baseUrl: globalThis.location?.origin ?? "",
  headers: { "X-Requested-With": "sound-sprouts" },
  fetch: (request: Request) => globalThis.fetch(request),
  credentials: "same-origin",
});
api.use(unauthorized);

/** URL of a stored file (picture, recording); served only through the guarded media endpoint. */
export function mediaUrl(key: string): string {
  return `/api/media/${encodeURIComponent(key)}`;
}
