---
id: TASK-6
title: 'Frontend: OpenAPI types and parent mode'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-06 01:32'
labels: []
milestone: m-0
dependencies:
  - TASK-5
references:
  - docs/SPEC.md
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The parent-facing half of the React app. Implements SPEC.md section 2 (API types via openapi-typescript and openapi-fetch), section 7 (child setup), section 8 (goal review and approve, including the redaction preview), section 17 (parent word recordings, picture uploads, unpicturable-word list) and the frontend registry typing from section 9. Must work in iPad Safari and on a phone.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 API client uses the generated schema.d.ts with openapi-fetch; no hand-written request types
- [x] #2 Parent can log in, create and edit a child (settings from age defaults, custom on edit; offered new defaults when the child crosses an age band) and pick the approach
- [x] #3 Parent can create goals by picking from lists or pasting SLP text (with the editable redacted-text preview), review targets, levels, words, age-norm flags and unmapped items, edit, approve, and regenerate (the old draft is archived); parent can maintain the household redaction list
- [x] #4 Norms, processes, approach defaults and age-norm flags derived from unreviewed reference entries are visibly labeled unreviewed in parent mode (SPEC.md section 2, Clinical review)
- [x] #5 Parent can record a model per word (MediaRecorder, mp4/aac on iOS Safari) and upload pictures; the unpicturable-word and needs-a-picture pair lists are shown and a word leaves them once a picture is uploaded
- [x] #6 Frontend activity registry is typed so a backend activity id with no React component is a compile error
- [x] #7 Layouts work in iPad Safari and on a phone
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Add pinned test deps (jsdom, @testing-library/react, @testing-library/dom; npm --before=2026-10-22 so transitive deps are two weeks old too). Fetch stub for API mocks, no msw.
2. Write section 20 tests first: login flow, child form settings source, band-crossing offer and moved notice, redaction preview edit + re-redaction warning + LLM-off, goal review (flags, unmapped, notes, suggested approach, unreviewed labels), recorder MIME choice (mocked MediaRecorder), registry completeness (type-level).
3. App shell: hand-rolled history router (routes table, Link, navigate), AuthProvider over /auth/me, 401 -> login, ErrorBanner with server detail. Kid placeholder route for TASK-7.
4. API layer: web/src/api/hooks.ts, useQuery-style hook over openapi-fetch with types from schema.d.ts only; multipart bodySerializer for uploads.
5. Parent screens: children list, child form (create/edit, settings source, band offer, moved notice, approach change preview), goals list, goal from lists, paste SLP text (redaction preview), goal review/edit/approve/regenerate, redaction list editor, words/media (recordings, pictures, unpicturable and needs-a-picture lists).
6. Shared ReviewBadge for unreviewed reference entries.
7. activities/registry.ts typed Record over the rounds union activity_id with satisfies; stubs for say_it and minimal_pairs.
8. Responsive CSS (390/820), large touch targets.
9. make test, types-check, build; drive in browser against make dev with seeded fake household; finalize and commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions the spec did not settle:
- Router: hand-rolled History API router (web/src/router.tsx, ~80 lines) instead of a router library; the app has under ten routes.
- API mocks in tests: a typed fetch stub (web/src/test/api.ts, routes keyed by schema path templates so a typo fails tsc) instead of msw.
- Type aliases in web/src/api/types.ts go through openapi-fetch's Readable (openapi-typescript-helpers 0.1.0, already a transitive dep) because openapi-fetch widens tuples to arrays; every shape still comes from schema.d.ts.
- Registry: activityRegistry = {...} satisfies { [K in ActivityId]: ActivityComponent<K> }, ActivityId derived from SessionStart rounds' activity_id union. Missing, extra or swapped ids fail tsc (registry.test.ts uses @ts-expect-error for each).
- Goal edit does not add new words: the server does not check that an added word contains the target sound, so edit is limited to unticking words (unticking a target word drops its pair's contrast words), level and minimal-pairs choices.
- Confirmations are inline (ConfirmButton), not modals.
- Regenerate routes by the goal's source: pasted-text goals go to the paste screen prefilled with input_text, list goals to the list picker prefilled; both send replaces_goal_id so the old draft is archived on save.
- 'Use age defaults again' on a custom child posts the band action apply.
- Needs-a-picture pairs are aggregated client side from every child's non-archived goals (pairs_needing_picture); there is no household endpoint for it.
- All-words list shows at most 40 with a search box.
- Recorder MIME: on iOS Safari (iPhone/iPad/iPod, or Macintosh with touch points) mp4/aac is preferred even when webm reports support; elsewhere webm/opus first.
- The login screen renders at whatever URL the parent is on, so after sign-in they land where they were.
- npm installs use --save-exact --before=2026-10-22 so transitive deps are also two weeks old.

Validation: make test green, make types-check clean (schema.d.ts unchanged), make build OK. Browser (in-app, make dev on scratch sqlite DB outside the repo, fake household parent@example.test, child Testy): at 390x844 login, create child, goal from lists with review/untick/save/approve, redaction list save, paste preview with [CHILD]/[DATE]/[PHONE]/[SLP] counts and LLM-off notice; at 820x1180 words page two-column, picture upload and revert, recording upload/playback/delete (synthetic webm, mic blocked in the pane), approach change preview with archive gate, edit settings to custom, band offer apply, automatic moved notice acknowledge.

Observations for other tickets: kid mode is TASK-7 (placeholder route /kid/:childId); minimal_pairs approach only offers the word level because the listening activity is not registered; seed bank has no unpicturable words so that list was verified by tests only; picture source is TASK-24; household word creation is TASK-15; no manual per-target level override screen outside goal review.

Review round 1 fixes (6 findings):
1 (high) GoalReview target cards are keyed by a key fixed when the goal loads (goal id, load counter, original index), not by array index, so removing a target no longer hands its word state to the next card; every reload gets fresh keys so card state resets. Test: remove the first of two targets, untick a word on the other, PUT carries that target's own words (fails with index keys).
2 (medium) ChildForm number fields are held as text while editing (a field can be cleared and retyped). On save they must be whole numbers of 1 or more with shortest <= longest and fewest <= most; otherwise the save is refused with an alert and a per-field error (aria-invalid, aria-describedby). Tests: clear and retype; inverted range and empty field refused, then saved once fixed.
3 (low) Review badges added to approach-change preview lines (kept and archived), the From-lists 'In this goal' list and the pair-set process name in goal review, via a shared TargetName/targetReview helper in describe.tsx (status read from the reference entry). Test on the pair-set label.
4 (low) A 503 from from-slp-text no longer turns the paste path off; Send is disabled only when the preview reports llm_configured false. The error shows and Send stays enabled for a retry. Test updated.
5 (low) describe.tsx TargetLike is now Pick<GoalPick, ...> & Partial<Pick<GoalTarget, 'process' | 'phoneme'>>, no hand-written shape.
6 (low) Goal list links and 'Back to the child' get class tap-link (inline-flex, min-height 44px). CSS only, not re-measured in a browser.
Validation: make test green (729 backend, 34 web), make types-check clean.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Parent mode of the React app: typed openapi-fetch client over schema.d.ts, login, child create/edit with settings source, band offer and moved notice, approach change preview, goals from lists or pasted SLP text with editable redaction preview, review/edit/approve/regenerate, redaction list editor, words page with picture upload and MediaRecorder model recordings, unreviewed labels, typed activity registry, 390/820 layouts. Verified with vitest (section 20 tests), make test, types-check, build, and a browser run against make dev at 390 and 820 wide.
<!-- SECTION:FINAL_SUMMARY:END -->
