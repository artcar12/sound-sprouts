---
id: TASK-34
title: >-
  Plain-language parent UI from a swappable text dictionary, clinical terms as a
  toggle
status: Done
assignee:
  - '@claude'
created_date: '2026-11-06 19:03'
updated_date: '2026-11-07 18:14'
labels:
  - frontend
  - ux
dependencies: []
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the TASK-8 phone walkthrough (2026-11-06). The parent side reads like a tool for a trained SLP, not a parent using it cold. Example: after Close or Not yet, the optional "What did you hear?" panel lists error names (Velar fronting, Stopping, Gliding of liquids) that a parent can't map to what they heard. The same goes for levels (Isolation, Syllable), target kinds, approach names and the goal review screen. Today the UI text is not in one place: most strings are inline in components, a few label maps sit in web/src/reference.ts and web/src/parent/describe.tsx, and clinical names (processes, approaches, phonemes) come from content/*.yaml through the API. The user wants all user-facing wording in a dictionary that can be swapped at runtime, with plain language as the default and clinical terms behind a toggle. The engine, data model and stored ids stay clinical; only what the parent sees changes. Kid-mode text is in scope for the move to the dictionary but not for rewording. Related: TASK-31 (review badge setting) is another display setting; the two should share one settings place.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A written plan (dictionary format and location, how YAML-sourced names get plain and clinical forms, where the toggle lives, wording review approach) is agreed with the user before implementation
- [x] #2 Every user-facing string in parent mode comes from the dictionary; none are left inline in components
- [x] #3 Reference-data names and descriptions shown to parents (processes, approaches, levels, target kinds, phonemes) have a plain-language form and a clinical form
- [x] #4 Plain language is the default; a toggle switches to clinical terms immediately, without a reload, and the choice persists
- [x] #5 Plain-language labels for error types say what the parent would hear (for example says t for k, tat for cat)
- [x] #6 A test fails if a dictionary key used in the UI is missing from either the plain or clinical set
- [x] #7 SPEC.md describes the dictionary and the toggle, with a changelog entry
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Plan for AC #1 (needs the owner's agreement before any child starts).

Size today: roughly 300 user-facing strings across about 25 files. Biggest: parent/ChildPage, WordsPage, GoalReview, ChildForm, kid/KidMode, GoalFromLists, describe.tsx, session.tsx, parent/routes.tsx, PrivacyPage, activities/shared.tsx (the "What did you hear?" panel). Label maps already exist in web/src/reference.ts (KIND_LABEL, LEVEL_LABEL), parent/describe.tsx (POSITION_TEXT, POSITION_LABEL, SettingsList), kid/KidMode.tsx (ACTIVITY_NAME), kid/errorTypes.ts ("Distortion", "Something else"), kid/feedback.ts (praise lines, checked against FEEDBACK_BANNED). Reference names reach the UI two ways: the full GET /api/reference (ReferenceOut: phonemes, processes, approaches by id; activities carry only id/levels/scored) and denormalized ReviewRef {id, name, review_status} inside TargetOut, goals and recording_needs (app/api/schemas.py approach_ref/process_ref/phoneme_ref; a phoneme's name is "/ipa/").

1. Dictionary format and location: typed TypeScript modules, not JSON fetched at runtime.
   - web/src/text/ holds common.ts (wording that does not change with terms: buttons, headings, hints, kid mode), plain.ts and clinical.ts (only the term-bearing wording: levels, target kinds, positions, activity names, error-type extras, norm/flag phrasing that names a clinical concept), and index.ts with the t() function, a TextProvider and a useText() hook.
   - Why TS modules: tsc checks every key at compile time (t() takes a Key union derived from the modules), no loading state or failure path, no new dependency (no i18n library, which also keeps the two-week supply-chain rule simple), and the whole set is a few KB. JSON loaded at runtime would add a fetch, a failure screen and lose the compile-time key check for no gain at this size.
   - Swappable at runtime: the active dictionary is a value in React context, built as {...common, ...sets[terms]}. Changing the set (the terms toggle, or a whole new bundle later such as another language) re-renders every consumer without a reload. 34a proves this with a test that swaps sets through the provider.
   - Key naming: dot paths by area then screen then element, lowerCamel segments: common.save, common.cancel, parent.childPage.startPractice, parent.goalReview.approve, kid.feedback.praise, term.level.isolation, term.kind.pattern, term.position.initial, term.activity.say_it, term.errorType.distortion. Enum-driven keys use the stored id as the last segment so they can be typed as template-literal keys (term.level.${Level}).
   - Interpolation: {name} placeholders, t("parent.flag.typical", {subject, norm, age}). Plurals: an entry may be {one, other} and t() picks with Intl.PluralRules("en"). Lists (kid praise lines) are arrays. Rich text (a sentence with a link or bold word) uses tRich() with element slots ({link}) rather than splitting a sentence into fragments.
   - Kid mode: its text moves into common.ts unchanged; FEEDBACK_BANNED keeps checking every kid feedback value from the dictionary.
   - Out of scope (owner to confirm): text the server sends (about 50 HTTPException details, planner skip reasons, LLM unmapped reasons). They stay server-side English for now; the frontend keeps prefixing skip reasons with the dictionary's activity name.

2. Plain and clinical forms of YAML-sourced names: in the YAML, served by the API (not a frontend map).
   - Rule: a name lives where the thing is defined. Processes, approaches and phonemes are defined in content/*.yaml, so their plain forms go there: processes and approaches get plain_name (required) and plain_description (optional, falls back to description, which is already fairly plain); consonant phonemes get plain_name (required, e.g. "k", "sh", "th as in thin"); vowels may omit it and fall back to "/ipa/". Pydantic makes a missing required plain form a startup failure, which is the reference-data side of the missing-key guarantee.
   - Levels, target kinds, positions, activities and the distortion/other error types are engine enums, not YAML, so their plain and clinical forms are term.* keys in plain.ts and clinical.ts.
   - API: ReferenceOut carries the new fields automatically through the models; ReviewRef gains plain_name so targets, goals and recording_needs carry both forms; make types regenerates. Stored ids, the engine, scheduler, LLM prompts and evals stay clinical and unchanged. make export-reference shows both forms so the SLP sees them.
   - One frontend helper picks the form: useRefName() returns (entry) => terms === "plain" ? entry.plain_name : entry.name; targetTitle, RefLabel, errorChoices, phonemeName and the approach/process selects go through it.
   - Why not a frontend map keyed by id: the plain wording would drift from the YAML when entries are added (a vitest cannot easily read content/*.yaml without a YAML dependency), and the SLP export would not show it.

3. Toggle: a terms key on the TASK-31 display settings, terms: "plain" | "clinical", default "plain". DisplaySettings field with default, optional DisplaySettingsPatch field, make types, DEFAULT_DISPLAY in session.tsx and the default in web/src/test/render.tsx. Missing key reads as plain, so existing households get plain with no migration. SettingsPage Display section gets a two-option control ("Everyday words" / "Clinical terms", final wording in 34c). TextProvider reads useDisplaySettings().terms, so the switch is immediate; updateDisplay persists it per household. Tests that assert clinical names today opt in with a clinicalTerms() helper like badgesOn().

4. Wording review (AC #5 and the rest of the plain wording): the 34c builder drafts, the owner reviews before anything is committed.
   - The builder writes a review table to the shared side-session notes folder (outside the repo): one row per changed key or YAML plain field, with screen, current text, proposed plain text, clinical text, and a short style guide at the top (say what you would hear, no jargon, "your child", short sentences, sentence case, no em dashes).
   - Error types: each process gets a "what you would hear" label (e.g. fronting: "says t for k, tat for cat"), stored as a plain_heard field in processes.yaml; when the target names a sound the panel may show the sound-specific example. Clinical mode keeps the process name.
   - The owner marks rows accept / edit / reject (optionally after looking at the draft in the dev server); the builder applies only approved rows and commits. Nothing in 34c is committed before that.

5. Missing-key test design (AC #6), vitest in web/src/text/text.test.ts:
   - plain.ts and clinical.ts have exactly the same key set, and no key in either is also in common.ts.
   - Every key used in web/src (scan of non-test .ts/.tsx for t("..."), tRich("...") literals, plus each template-literal family expanded over its enum values, e.g. term.level.* over LEVELS) exists in common or in both term sets.
   - No value is empty; {placeholders} match between a plain value and its clinical counterpart; plural entries have one and other.
   - A guard that fails if a component passes a non-literal, non-typed key to t() (keeps the scan honest).
   - tsc already rejects unknown keys at compile time; the test is the explicit, readable failure the AC asks for. The YAML side is covered by pytest (startup validation and a test that every process, approach and consonant has plain_name).

Split (each child is one builder session plus review):
- 34a Text dictionary infrastructure: web/src/text, provider, runtime swap, every parent-mode and kid-mode string moved with today's wording unchanged (both term sets hold today's wording, so existing tests keep passing as a refactor check), the missing-key test, SPEC section and changelog for the dictionary and the planned terms toggle. Parent AC #2, #6, #7.
- 34b Plain and clinical reference names and the terms toggle: YAML plain fields with a first plain draft, loader/model/API/ReviewRef/types, useRefName(), term.* plain values, the terms display setting and Settings control, SPEC 5 and 6 updates for what it adds. Parent AC #3, #4.
- 34c Plain-language wording pass: the reviewed rewrite of the plain set and YAML plain fields, plus the error-type heard labels. Parent AC #5.
Cut notes: SPEC AC #7 stays in 34a as agreed, so 34a documents the toggle as designed and 34b corrects SPEC for what it actually ships. 34b must write a first plain draft of reference names because AC #3 cannot be met with placeholders; 34c's review covers those too. 34c needs a small code change (plain_heard field and its use in errorChoices), not only wording.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-06: the owner approved the plan as written (AC #1).

2026-11-07: children done, AC #2 to #7 checked against the code at af7f911 (not only the child reports).
- #2 every parent-mode string from the dictionary: TASK-34.1 moved all client wording into web/src/text (scan in text.test.tsx), TASK-34.2 moved the remaining raw enum ids (levels, scheduler names, goal statuses, session look), TASK-34.4 moved server-sent text (errors, skip reasons, unmapped reasons, notes, recording needs) to server.<code> keys. A grep of parent, kid and shared components finds no inline JSX text or attribute literals.
- #3 plain and clinical reference names: TASK-34.2 (plain_name required on processes, approaches and consonants in app/reference/models.py; 13 processes, 3 approaches, 24 phonemes in content/*.yaml carry it; levels and kinds are term.* keys in both sets).
- #4 plain default, immediate toggle, persisted: TASK-34.2 (display_settings terms default plain, Settings radio, inner TextProvider; terms.test.tsx 'switches to clinical terms at once, without reloading, and saves it for the household'); TASK-34.4 made errors already on screen follow the switch too.
- #5 what-you-hear error labels: TASK-34.3 (plain_heard on all 13 processes, sound-specific heardLabel in web/src/kid/errorTypes.ts).
- #6 missing-key test: TASK-34.1 (text.test.tsx), extended by TASK-34.4 to every server code (vitest, tsc and pytest).
- #7 SPEC: 3.1 Text dictionary, changelog 1.19 (34.1), 1.20 (34.2), 1.21 and 1.22 (34.3), 1.23 (34.4).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Plain-language parent UI from a swappable text dictionary with a clinical-terms toggle, delivered in four children: 34.1 dictionary infrastructure, 34.2 plain and clinical reference names plus the terms setting, 34.3 owner-reviewed plain wording and what-you-hear labels, 34.4 server-sent text through the dictionary. All ACs verified against the code.
<!-- SECTION:FINAL_SUMMARY:END -->
