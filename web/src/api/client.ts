import createClient from "openapi-fetch";

import type { paths } from "./schema";

/** Typed API client. Paths and bodies come from the generated schema.d.ts (`make types`). */
export const api = createClient<paths>({ baseUrl: "/" });
