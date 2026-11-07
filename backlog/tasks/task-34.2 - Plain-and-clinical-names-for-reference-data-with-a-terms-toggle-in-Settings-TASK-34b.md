---
id: TASK-34.2
title: >-
  Plain and clinical names for reference data, with a terms toggle in Settings
  (TASK-34b)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-07 01:16'
updated_date: '2026-11-07 02:27'
labels:
  - frontend
  - backend
  - ux
dependencies:
  - TASK-34.1
parent_task_id: TASK-34
ordinal: 37000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Second step of TASK-34 (read its plan). Parents see clinical names they can't map to anything: process names (Velar fronting), approach names, phonemes as /ipa/, levels (Isolation), target kinds. Processes, approaches and phonemes are defined in content/*.yaml and reach the UI through GET /api/reference and the ReviewRef names inside targets and goals; levels, kinds, positions and activities are engine enums. The plan puts plain forms where each thing is defined (YAML fields served by the API for the first group, dictionary term keys for the second) and adds the switch as a terms key on the TASK-31 display settings (see TASK-31 implementation notes for how to add a key). Stored ids, the engine and LLM prompts stay clinical. Plain values here are a first draft; TASK-34c's owner-reviewed pass refines them.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Reference-data names and descriptions shown to parents (processes, approaches, levels, target kinds, phonemes) have a plain-language form and a clinical form
- [x] #2 A process, approach or consonant phoneme without its plain form fails reference validation at startup, and a pytest covers it
- [x] #3 Plain forms reach every place a name shows: reference lookups and the ReviewRef names in targets, goals and recording needs
- [x] #4 Plain language is the default for new and existing households; a toggle on the Settings screen switches to clinical terms immediately, without a reload, and the choice persists per household
- [x] #5 Stored ids, engine behavior and LLM prompts are unchanged
- [x] #6 Tests cover the default, both states, the immediate switch and persistence; SPEC sections 5 and 6 and the changelog reflect the fields and the setting as shipped
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: pytest for missing plain_name on process/approach/consonant failing startup, shipped content has plain names, API carries both forms (reference, ReviewRef in children/goals/recording needs), terms display setting default/patch/422/per household/no migration, LLM prompts keep clinical names; vitest for plain default, clinical opt-in, Settings toggle applies at once and persists, error choices in both terms.
2. Backend: plain_name / plain_description on Process and Approach, plain_name on Phoneme (required for consonants via validator), YAML first drafts, ReviewRef.plain_name, export-reference columns, DisplaySettings.terms; make types.
3. Frontend: refName/refDescription on the Text object plus useRefName(); targetTitle, RefLabel, errorChoices, phonemeName, approach/process/sound selects through them; inner TextProvider in HouseholdProvider reading terms (review finding a); DEFAULT_DISPLAY, signedInRoutes default, clinicalTerms()/displaySettings() helpers; Settings radio pair.
4. Review finding b: activity ids, scheduler id and config keys, level ids, goal status and visual_complexity on parent screens through dictionary keys.
5. First-draft plain term values in plain.ts; SPEC 3.1, 5, 6, 16, 20 and 1.20 changelog.
6. make types, make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions:
- Plain forms: Process/Approach.plain_name required (NonEmptyStr), plain_description optional (no shipped entry sets one yet: the descriptions are already parent-friendly, and the frontend falls back to description). Phoneme.plain_name optional in the model with a validator requiring it for consonants; Phoneme.display_name (/ipa/) and display_plain_name (plain_name or /ipa/) are the server's two forms, used by ReviewRef and export-reference. ReviewRef.plain_name is a required string (vowels and unknown approach ids fall back to the clinical form), so the TS type is non-optional.
- First plain drafts: 13 processes, 3 approaches, 24 consonants in content/*.yaml; plain.ts term values for levels, levelShort, target kinds (pattern), clusters ("blends"), activity minimal_pairs ("Word pairs"), distortion ("Sounds a bit off"), scheduler names and config keys. Positions, norm and flag phrasing left as they were. All of it is for TASK-34.3 to review with the owner. Noted for 34.3: the RecordingWarning sentence starts with term.level ("The sound on its own needs your own recording of s said on its own") and reads awkwardly in plain; single-letter plain names mid-sentence may want quotes.
- Picker: refName and refDescription live on the Text object from makeText(terms), so components get them from useText() and helpers that take t also take refName (targetTitle, targetSubject, errorChoices, processNames, phonemeName, soundChoice). useRefName() is the hook form. Sound selects show "th (as in thin)" in plain and "/θ/ (th voiceless)" in clinical (soundChoice).
- GoalReview's flag subject came from title.split(" ")[0], which breaks on multi-word plain names; it now uses targetSubject().
- Toggle: DisplaySettings.terms Literal[plain, clinical] = plain, optional on the patch; no migration (missing key reads as plain). Settings screen: a radio pair in the Display section, saved through updateDisplay like the badge toggle. Test helpers: displaySettings(changes) builds a full settings body, badgesOn() and clinicalTerms() wrap it, so the two combine (displaySettings({show_review_badges: true, terms: "clinical"})).
- Review finding (a): HouseholdProvider wraps its children in an inner TextProvider with terms from the display settings; the outer one in App.tsx stays for login and session errors. TextProvider now inherits terms and bundle from the provider above when a prop is left out, so a whole-bundle swap on the outer provider still reaches the inner one. TODO removed; SPEC 3.1 describes both providers.
- Review finding (b): session_template activity ids -> term.activity.*; scheduler id -> term.scheduler.* and config keys -> term.schedulerConfig.* (SCHEDULER_IDS / SCHEDULER_CONFIG_KEYS in reference.ts, unknown values shown as written, unreachable while the server validates configs); level ids in ChildPage (moves, stays at, archived list, targets list) and GoalFromLists -> new term.levelShort.* family; goal status in ChildPage and GoalReview -> common parent.goalStatus.*; visual_complexity in SettingsList -> common parent.settingsList.lookValue.*. Wording kept as before in clinical (activity names are now capitalised as in the rest of the app: "Say it" rather than "say it").
- Optional cleanups done: text.test.tsx families for levels, kinds, positions, goal statuses and looks are built from satisfies Record<Enum, true> objects (and a test checks LEVELS/TARGET_KINDS/POSITIONS cover them), comment corrected; index.tsx and common.ts name text.test.tsx.
- AC #5: no change to ids, engine, schedulers, LLM prompts or evals; tests/llm test_prompts_use_clinical_names_only checks prompts carry clinical names and no plain ones.
- Outside the ticket (34.4): server-sent text still names sounds as /ipa/ (recording_needs.message via say_it._ipa, goals._describe) whatever the terms setting; SPEC 3.1 says so.

Validation: make test green (ruff All checks passed; 844 pytest passed; tsc clean; vitest 16 files / 128 tests passed). make types regenerated schema.d.ts (ReviewRef.plain_name, plain fields on Process/Approach/Phoneme, DisplaySettings.terms).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Processes, approaches and consonants carry an everyday plain_name (processes and approaches an optional plain_description) beside the clinical name in content/*.yaml, required at startup; the API serves both, including in ReviewRef, and export-reference shows both. A household terms display setting (plain by default, or clinical) is chosen on the Settings screen and applied at once through an inner TextProvider in HouseholdProvider; useText().refName / useRefName() pick the form everywhere a reference name shows, and level, scheduler, goal-status and look ids on parent screens now come from the dictionary. SPEC 1.20 updates 3.1, 5, 6, 16 and 20. Verified with make test (844 pytest, 128 vitest) and make types.
<!-- SECTION:FINAL_SUMMARY:END -->
