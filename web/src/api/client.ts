import createClient from "openapi-fetch";

import type { paths } from "./schema";

/**
 * Typed API client. Paths and bodies come from the generated schema.d.ts (`make types`).
 * The backend refuses state-changing requests without X-Requested-With (CSRF, SPEC 18).
 */
export const api = createClient<paths>({
  baseUrl: "/",
  headers: { "X-Requested-With": "sound-sprouts" },
});
