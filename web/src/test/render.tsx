import { render } from "@testing-library/react";

import { App } from "../App";
import type { DisplaySettings } from "../api/types";
import { type Handler, mockApi, type Reply, type RouteKey } from "./api";
import { agreement, child, me, reference, words } from "./fixtures";

/** Signed-in defaults; tests override or add routes. */
export function signedInRoutes(): Partial<Record<RouteKey, Handler | Reply>> {
  return {
    "GET /api/auth/me": { body: me },
    "GET /api/reference": { body: reference },
    "GET /api/children": { body: [child()] },
    "GET /api/children/{child_id}": { body: child() },
    "GET /api/children/{child_id}/goals": { body: [] },
    "GET /api/children/{child_id}/targets": { body: [] },
    "GET /api/children/{child_id}/suggestions": { body: [] },
    "GET /api/children/{child_id}/practice-check": { body: { ready: true, skipped: [] } },
    "GET /api/children/{child_id}/confusion": { body: [] },
    "GET /api/children/{child_id}/confusion/analysis": { body: null },
    "GET /api/children/{child_id}/probes": { body: [] },
    "GET /api/children/{child_id}/auto-assist/agreement": { body: agreement() },
    "GET /api/households/{household_id}/words": { body: words },
    "GET /api/households/{household_id}/words/unpicturable": { body: words.filter((w) => !w.picture) },
    "GET /api/households/{household_id}/recordings": { body: [] },
    "GET /api/households/{household_id}/redaction-terms": { body: [] },
    "GET /api/households/{household_id}/display-settings": { body: DEFAULT_DISPLAY },
    "GET /api/households/{household_id}/retention": { body: { recording_retention: "keep", removed: 0 } },
    "GET /api/households/{household_id}/audit-events": { body: [] },
  };
}

export const DEFAULT_DISPLAY: DisplaySettings = {
  show_review_badges: false,
  terms: "plain",
  walkthrough: true,
  walkthrough_seen: [],
  style: "soft",
};

/** Household display settings with some keys changed from the defaults (combine helpers here). */
export function displaySettings(changes: Partial<DisplaySettings>): Partial<Record<RouteKey, Handler | Reply>> {
  return { "GET /api/households/{household_id}/display-settings": { body: { ...DEFAULT_DISPLAY, ...changes } } };
}

/** Household display settings with the SLP review badges turned on (TASK-31). */
export function badgesOn(): Partial<Record<RouteKey, Handler | Reply>> {
  return displaySettings({ show_review_badges: true });
}

/** Household display settings with clinical terms instead of everyday words (TASK-34.2). */
export function clinicalTerms(): Partial<Record<RouteKey, Handler | Reply>> {
  return displaySettings({ terms: "clinical" });
}

/** Household display settings with the getting-started tips turned off (TASK-32). */
export function walkthroughOff(): Partial<Record<RouteKey, Handler | Reply>> {
  return displaySettings({ walkthrough: false });
}

/** A display-settings PATCH handler that keeps what was sent, like the server (TASK-32). */
export function storedSettings(start: DisplaySettings = DEFAULT_DISPLAY): Handler {
  let stored = { ...start };
  return ({ body }) => {
    stored = { ...stored, ...(body as Partial<DisplaySettings>) };
    return { body: stored };
  };
}

/** Render the whole app at a path against a stubbed API. */
export function renderAt(path: string, routes: Partial<Record<RouteKey, Handler | Reply>>) {
  window.history.replaceState(null, "", path);
  const api = mockApi(routes);
  const view = render(<App />);
  return { api, ...view };
}
