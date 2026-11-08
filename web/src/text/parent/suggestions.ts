import type { Entry } from "../index";

/**
 * Wording around suggestions (SPEC 11, 14, TASK-13): the child page's panel and the kid-mode
 * parent menu. The headline per kind names a level or status, so it lives in the term sets
 * (`term.suggestion.*`). Keys: parent.suggestions.*
 */
export const suggestionsText = {
  "parent.suggestions.aria": "Suggestions",
  "parent.suggestions.title": "Suggestions",
  "parent.suggestions.hint": "The app noticed these from practice. Nothing changes until you approve.",
  "parent.suggestions.sessionTitle": "Suggestions from this session",
  "parent.suggestions.approve": "Approve",
  "parent.suggestions.noted": "Got it",
  "parent.suggestions.dismiss": "Dismiss",
  "parent.suggestions.judged": "{percent} right over the last {count} tries.",
  "parent.suggestions.probe": "{percent} right on the check tries in round {cycle}.",
  "parent.suggestions.someTarget": "A target",
  "parent.suggestions.status.approved": "Approved.",
  "parent.suggestions.status.dismissed": "Dismissed.",
  "parent.suggestions.status.stale": "No longer applies.",
} satisfies Record<string, Entry>;
