---
id: TASK-57
title: >-
  Everyday wording: remove clinical leftovers (kappa, scheduler numbers, SLP and
  IEP terms)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:43'
updated_date: '2026-11-11 19:14'
labels:
  - frontend
  - ux
  - copy
dependencies: []
priority: medium
ordinal: 65000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 7). Leftovers from TASK-34.3 in the everyday term set: kappa in the scoring helper panel (text/plain.ts, AutoAssistPanel.tsx), the approach summary reading like scheduler config (80% over 20 tries, Close counts as 0.5), and unexplained SLP, motor-planning, IEP/IFSP.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The everyday set leads with percent agreement; kappa appears only in the clinical set or behind a 'what is this' detail
- [x] #2 The approach summary uses plain wording (e.g. about 8 in 10 right lately) with exact numbers behind a detail
- [x] #3 SLP, IEP/IFSP and motor-planning are spelled out or explained in the everyday set
- [x] #4 text.test.tsx passes; owner reviews the new wording
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. AutoAssistPanel: plain terms show only the percent agreement sentence inline; the kappa sentence (or kappaNone) moves into a <details> with a new 'what about lucky matches' summary key (term.autoAssist.kappaMore in both sets). Clinical terms keep kappa inline as today. Plain kappa/kappaNone values reworded as the detail body.
2. ApproachSection: new term-set keys term.schedulerRule.accuracy/time_based (same placeholders in both sets) give a one-sentence rule (plain: about 8 in 10 right lately; clinical: percent). parent.childPage.approachDetails becomes 'Each session: {activities}. {rule} These are the app's starting settings.'; the exact scheduler name and config list move into a <details> (new common keys approachExact, approachExactList). reference.ts gains a rate formatter (plain 'N in 10', clinical percent). Applies to both term sets.
3. SLP, IEP/IFSP, motor planning: plain set spells out speech therapist (SLP) and explains motor planning; goalFromText.ts (common, the paste page) explains SLP in the title and IEP/IFSP in the intro. Other common-file SLP uses listed as a follow-up for the owner, not changed.
4. Update tests asserting the old wording (auto-assist, terms, suggestions, confusion-analysis, goal-from-text), add cases for the details. make test green. Notes list every changed string old/new for owner review.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation (awaiting owner review of wording, AC 4):
- AutoAssistPanel: in everyday words the agreement line shows percent agreement only; the kappa sentence (or the can't-be-worked-out sentence) sits in a <details> "What about lucky matches?" (data-testid kappa). Clinical terms keep kappa inline, unchanged.
- ApproachSection: the summary is "Each session: {activities}. {rule}These are the app's starting settings." with a one-sentence rule from term.schedulerRule.accuracy / time_based (plain rate "N in 10" via new reference.ts schedulerRate, clinical whole percent). The scheduler name and full config list moved into an "Exact settings" <details> in BOTH term sets (clinical summary changed too: "Level advances at 80% accuracy." inline, threshold 0.8 etc. behind the detail). Rule is omitted when the headline config value is missing.
- SLP, IEP/IFSP, motor planning: plain set spells out "speech therapist (SLP)" and explains motor planning; goalFromText.ts (common, the paste screen) explains SLP in the title and IEP/IFSP in the intro.
- SPEC 1.62 (3.1, 15, changelog). Version number may collide with sibling branches; renumber on merge.
- Tests: auto-assist, terms (approach summary, schedulerRate), suggestions, confusion-analysis updated.

Changed strings (old -> new):
plain.ts
- term.autoAssist.kappa: "Kappa {kappa}: {band}. Kappa leaves out the agreement you'd get by luck; 1 is perfect, 0 is no better than luck." -> "Some of those matches would happen by luck. Leaving those out, it's {band} (kappa {kappa}, where 1 is a perfect match and 0 is no better than luck)." (now inside the detail)
- term.autoAssist.kappaNone: "Kappa can't be worked out, because every score so far was the same." -> "Every score so far was the same, so the app can't tell yet how many of the matches were luck." (inside the detail)
- term.autoAssist.kappaMore (new): "What about lucky matches?"
- term.schedulerRule.accuracy (new): "Your child moves up a level after getting about {rate} right lately."
- term.schedulerRule.time_based (new): one "Your child works on each sound pattern for one session, then moves to the next." / other "Your child works on each sound pattern for {count} sessions, then moves to the next."
- term.suggestion.mentionToSlp: "Mention to the SLP" -> "Mention to your speech therapist (SLP)"
- server.llm_not_configured: "Reading SLP goals isn't set up here. Pick goals from the lists instead." -> "Reading goals from your speech therapist (SLP) isn't set up here. Pick goals from the lists instead."
- server.mention_to_slp: "Some words come out differently each time. Mention this to your SLP: very inconsistent errors can point to a motor-planning difference that needs a different approach." -> "Some words come out differently each time. Mention this to your speech therapist (SLP): a word that comes out a different way every time can mean your child finds it hard to plan the mouth movements for speech (motor planning), which needs a different kind of practice."
clinical.ts (new keys only)
- term.autoAssist.kappaMore (new, not shown: clinical keeps kappa inline): "Cohen's kappa"
- term.schedulerRule.accuracy (new): "Level advances at {rate} accuracy."
- term.schedulerRule.time_based (new): one "Targets rotate every session." / other "Targets rotate every {count} sessions."
parent/childPage.ts (common, both sets)
- parent.childPage.approachDetails: "Each session: {activities}. Your child moves up a level based on {scheduler}{config}. These are the app's starting settings." -> "Each session: {activities}. {rule}These are the app's starting settings."
- parent.childPage.approachExact (new): "Exact settings"
- parent.childPage.approachExactList (new): "Based on {scheduler}: {config}."
parent/goalFromText.ts (common, both sets)
- parent.goalFromText.title: "Paste SLP goals for {name}" -> "Paste goals from {name}'s speech therapist (SLP)"
- parent.goalFromText.intro: "Paste goals from an evaluation, plan of care, IEP/IFSP or progress note. ..." -> "Paste goals from an evaluation, plan of care, progress note, school plan (IEP) or early intervention plan (IFSP). ..." (rest unchanged)

Rendered examples (Traditional articulation, plain): "Each session: Say it. Your child moves up a level after getting about 8 in 10 right lately. These are the app's starting settings." Exact settings: "Based on how often your child gets it right: moves up at 80% right, counting the last 20 tries, moves back below 30% right, a Close counts as 50% of a right try."
Scoring helper, plain: "It agrees with you 75% of the time, over 24 tries." then detail: "Some of those matches would happen by luck. Leaving those out, it's a fair match (kappa 0.51, where 1 is a perfect match and 0 is no better than luck)."

Not changed, for the owner to decide (follow-up): bare "SLP" in common (both-set) strings: common.ts review.changed "SLP changed", review.unreviewed hint, review.changedTitle/changedTitleNote, parent.settings.badges "Show SLP review labels" and its hint, terms hint; childPage.goalSource.slp_text, childPage.pasteSlpGoals "Paste SLP goals"; confusion.analysis.slpAria; childForm.nicknamesHint; goalReview (3 strings); privacyPage (intro, kinds hint, kindSlp "SLP"); walkthrough goals step; goalFromText.namesHint and .paste. The paste screen title now explains SLP, so those keep the acronym; sweeping them means editing many sibling-owned files and changing clinical too.

Validation: ruff clean, pytest 1460 passed, tsc clean, vitest 39 files / all tests passed (machine overloaded by parallel sessions, so vitest ran in batches with fewer workers; confusion-analysis failed once with the known flake and passed on rerun). Not checked in a running dev server.

2026-11-11: owner approved all changed strings as listed above ("Approve wording"). The bare-SLP follow-up (shared strings that still say SLP) stays open.

Merged local main (SPEC conflict: kept every changelog entry, TASK-57 entry now 1.67, header 1.67; text files auto-merged). After merge: tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on auto-assist, terms, suggestions, confusion-analysis, text, kidmode, children: 7 files, 102 tests passed, no errors. Reviewer: PASS. Open follow-up (not started): bare SLP in shared strings (common.ts review labels and settings, childPage, confusion, childForm, goalReview, privacyPage, walkthrough, goalFromText namesHint/paste).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Everyday wording drops clinical leftovers. The scoring helper leads with percent agreement; in everyday words kappa sits behind a 'What about lucky matches?' detail (clinical keeps it inline). The approach summary gives the scheduler's rule in one sentence (about 8 in 10 right lately; clinical 80% accuracy) with the scheduler name and exact config behind an Exact settings detail in both term sets (new term.schedulerRule.* keys, reference.ts schedulerRate). SLP, IEP/IFSP and motor planning are spelled out or explained in the plain set and on the paste-goals screen. SPEC 1.67. Owner approved all changed strings 2026-11-11. Verified with make test before merge (ruff, pytest 1460, tsc, all 39 vitest files) and tsc plus the touched vitest files after merging main (102 tests). Follow-up open: bare SLP in shared strings.
<!-- SECTION:FINAL_SUMMARY:END -->
