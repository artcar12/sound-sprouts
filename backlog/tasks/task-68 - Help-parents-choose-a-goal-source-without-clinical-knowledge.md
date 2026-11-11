---
id: TASK-68
title: Help parents choose a goal source without clinical knowledge
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 16:52'
updated_date: '2026-11-11 18:46'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 76000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 18). After adding a child the parent sees two equal buttons (pick from lists, paste SLP goals), then target kind, position, blend and level; child creation silently defaults the approach to the first entry. A parent without a speech therapist doesn't know where to start.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The next step offers three paths in plain words: written goals from a speech therapist, a known sound, or not sure (log mix-ups first)
- [ ] #2 Pick from lists shows the common sound choice first, with position, blend and level behind more specific options
- [ ] #3 The child form asks the parent to confirm the approach (or leave the suggested one) instead of defaulting silently
- [ ] #4 Wording via the text dictionary; tests cover each path
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. NextStep (ChildPage.tsx, makeGoal step only): replace the two equal buttons with three plain-word paths, each a link with a one-line hint: written goals from a speech therapist (goals/paste), a sound I already know (goals/new), not sure yet (confusion log page, log mix-ups first). New keys in text/parent/walkthrough.ts; makeGoal tip reworded to match. GoalsSection buttons unchanged.
2. GoalFromLists.tsx: the sound (or pattern) picker comes first; What to practise (kind), position, blends and starting level move into a <details> 'More specific options' disclosure, defaults unchanged (sound, either, word level). Recording warning stays outside so it is never hidden. Localized: no change to the Add button or the picks list (TASK-55, TASK-49 touch those).
3. ChildForm.tsx (new child only): the approach select marks the first approach (reference order, traditional) as suggested and a hint asks the parent to keep it or pick the one their speech therapist uses, changeable later on the child page. No silent default.
4. Tests: walkthrough.test (three paths and hrefs, each path), goals.test (sound first, disclosure holds kind/position/blends/level, default pick posts sound at word level), children.test (suggested label and hint).
5. SPEC: section 7 (child form approach), 8 (pick from lists layout), 6 walkthrough next-step wording; changelog 1.62 entry. make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented (implementer, awaiting review):
- AC1: ChildPage NextStep (makeGoal only) asks 'Where are you starting from?' and offers three links, each with a plain line under it: 'We have written goals from a speech therapist' (goals/paste), 'I know which sound to work on' (goals/new), 'I'm not sure yet' (confusion log, note mix-ups first; its analysis can suggest targets). Keys in text/parent/walkthrough.ts (common set, plain in both term sets); makeGoal tip reworded. GoalsSection buttons unchanged. Small .goal-paths CSS rule (no bullets).
- AC2: GoalFromLists shows the sound (or pattern) picker first; What to practise, position, blends and starting level sit in a native <details> 'More specific options' (closed, open when regenerating via ?replaces=). Defaults unchanged. RecordingWarning stays outside. Add button and picks list untouched.
- AC3: ChildForm (new child) marks the first approach (traditional) '(suggested)' and adds a line asking the parent to check it, keep the suggested one if unsure, or choose their speech therapist's approach. Still a select, still preselected: judged as 'confirm or leave the suggested one'; reviewer may want a stronger explicit choice.
- AC4: walkthrough.test (three paths, hrefs, hints, each path navigates), goals.test (sound before closed disclosure, fields inside it, usual pick posts kind sound at word level), children.test (suggested label + ask line), review-labels.test expectations gain ' (suggested)'.
- SPEC 1.62: sections 7 and 8 plus changelog. TASK-52 also bumps to 1.62: renumber at merge.
- make test: ruff ok, pytest 1460 passed, tsc ok, vitest 591 (full run had worker-start timeouts under load; reran failures: all pass, children.test flaky once then passed).
<!-- SECTION:NOTES:END -->
