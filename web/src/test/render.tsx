import { render } from "@testing-library/react";

import { App } from "../App";
import { type Handler, mockApi, type Reply, type RouteKey } from "./api";
import { child, me, reference, words } from "./fixtures";

/** Signed-in defaults; tests override or add routes. */
export function signedInRoutes(): Partial<Record<RouteKey, Handler | Reply>> {
  return {
    "GET /api/auth/me": { body: me },
    "GET /api/reference": { body: reference },
    "GET /api/children": { body: [child()] },
    "GET /api/children/{child_id}": { body: child() },
    "GET /api/children/{child_id}/goals": { body: [] },
    "GET /api/children/{child_id}/targets": { body: [] },
    "GET /api/households/{household_id}/words": { body: words },
    "GET /api/households/{household_id}/words/unpicturable": { body: words.filter((w) => !w.picture) },
    "GET /api/households/{household_id}/recordings": { body: [] },
    "GET /api/households/{household_id}/redaction-terms": { body: [] },
    "GET /api/households/{household_id}/display-settings": { body: { show_review_badges: false } },
  };
}

/** Household display settings with the SLP review badges turned on (TASK-31). */
export function badgesOn(): Partial<Record<RouteKey, Handler | Reply>> {
  return { "GET /api/households/{household_id}/display-settings": { body: { show_review_badges: true } } };
}

/** Render the whole app at a path against a stubbed API. */
export function renderAt(path: string, routes: Partial<Record<RouteKey, Handler | Reply>>) {
  window.history.replaceState(null, "", path);
  const api = mockApi(routes);
  const view = render(<App />);
  return { api, ...view };
}
