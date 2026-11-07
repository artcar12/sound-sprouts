---
id: TASK-32.1
title: Child page next step and post-approve prompt (TASK-32a)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-07 18:31'
updated_date: '2026-11-07 18:53'
labels:
  - frontend
  - ux
dependencies: []
parent_task_id: TASK-32
type: feature
ordinal: 40000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First step of TASK-32 (read its implementation plan before starting; implementation waits until the owner has agreed it, TASK-32 AC #1). From the TASK-8 phone walkthrough: after adding a child, the child page shows Start practice as the primary button with nothing to practise, a bare 'No goals yet.' and 'Nothing yet. Approve a goal to start practising.', and after Approve on the goal review screen nothing points to practice. A first-time parent does not know that a goal must be made, then approved, before any target exists. This ticket adds the next-step prompts and the shared getting-started tips machinery (two household display settings keys, a Hide tips link, a Settings checkbox to reopen) that TASK-32.2 builds on. Wording comes from the text dictionary (SPEC 3.1) in the style of TASK-34.3.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 On the child page, a child with no approved goal and no draft goal shows a next-step panel at the top saying the next step is to make a goal, with links straight to Pick from lists (/parent/children/:id/goals/new) and Paste SLP goals (/parent/children/:id/goals/paste); while it shows, Start practice is not the primary button
- [x] #2 A child with a draft goal but no approved goal shows the panel saying to check and approve the draft, linking to the newest draft's review page
- [x] #3 A child with an approved goal shows no next-step panel, and Start practice is the primary button again
- [x] #4 On the goal review screen, an approved goal (right after Approve, and when opened later) shows a Next: start practice prompt with a link to kid mode for that goal's child (/kid/:childId)
- [x] #5 Household display settings gain walkthrough (bool, default true) and walkthrough_seen (list of step ids, default empty, only 'scoring' accepted for now); missing keys read as defaults with no migration, a PATCH changes only the keys sent and refuses an unknown step id; types regenerated with make types; frontend defaults updated in web/src/session.tsx and web/src/test/render.tsx
- [x] #6 Each prompt's explaining line (why the step is needed) is a getting-started tip with a Hide tips link; Hide tips saves walkthrough false and the tips disappear at once on every screen, while the prompt titles and links stay
- [x] #7 Settings, Display section, has a Getting-started tips checkbox bound to walkthrough; turning it on saves walkthrough true and clears walkthrough_seen, so the tips (including one-time ones) show again
- [x] #8 A reusable tip component and a hook over the household display settings (on, seen(step), markSeen(step), hide) exist for TASK-32.2 to use
- [x] #9 All new wording is dictionary keys (parent.walkthrough.* in a new web/src/text/parent/walkthrough.ts spread into common, parent.settings.walkthrough*), none inline; text.test.tsx passes
- [x] #10 Tests: vitest for the no-goal panel and its links, the draft-only panel, no panel with an approved goal, the post-approve prompt and its link, tips hidden with walkthrough off (a walkthroughOff() helper in web/src/test/render.tsx) while prompts stay, Hide tips PATCH and immediate hide, the Settings checkbox and its reopen PATCH; pytest for the two keys' defaults, patching and the unknown-step refusal; make test passes
- [x] #11 SPEC section 6 lists the two keys, with a changelog entry
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Backend: walkthrough (bool, default true) and walkthrough_seen (list of Literal['scoring'], default []) on DisplaySettings, optional on DisplaySettingsPatch; stored unknown step ids dropped on read, repeats stored once; pytest in tests/api/test_display_settings.py; make types.
2. Frontend defaults: DEFAULT_DISPLAY in web/src/session.tsx and web/src/test/render.tsx; walkthroughOff() helper.
3. Tests first: web/src/parent/walkthrough.test.tsx for the child page panel (no goal, draft only, approved), GoalReview start-practice prompt, tips off, Hide tips PATCH and immediate hide, Settings checkbox and reopen PATCH.
4. web/src/parent/walkthrough.tsx: useWalkthrough() hook {on, seen, markSeen, hide} and WalkthroughTip component with the Hide tips link; NextStep panel on ChildPage (Start practice secondary while it shows); Next: start practice prompt in the GoalReview approved banner.
5. Wording in web/src/text/parent/walkthrough.ts (parent.walkthrough.*) spread into common; parent.settings.walkthrough/walkthroughHint in common.ts; Settings checkbox.
6. SPEC 6 lists the keys, changelog 1.24. make test, commit with backlog files.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions:
- Shared pieces live in web/src/walkthrough.tsx (not under parent/) so kid mode (32.2) can import them: useWalkthrough() returns {on, seen(step), markSeen(step), hide()}; WalkthroughTip renders a role=note tip line plus a Hide tips link (optional hideLabel prop), and nothing while tips are off. Type WalkthroughStep is exported there too.
- walkthrough_seen PATCH replaces the whole list (markSeen sends the current list plus the step); repeated ids are stored once; a stored id this version doesn't know is dropped on read rather than failing every read (same spirit as retired keys).
- Next-step panel shows only once goals have loaded (no flash of the panel for households with goals); Start practice is primary while goals load. Newest draft = latest created_at, id as tie-break; archived goals ignored. In the panel the two make-goal links (and Check the goal, Start practice) are primary buttons since they are the way on.
- The GoalReview approved banner became a 'Next step' section: the approved note, the Next: start practice heading, the tip, and a Start practice button to /kid/:childId.
- Settings checkbox: on sends {walkthrough: true, walkthrough_seen: []}, off sends {walkthrough: false}.
- Wording: parent.walkthrough.* in web/src/text/parent/walkthrough.ts (common; no clinical idea named, so both term sets untouched); parent.settings.walkthrough and walkthroughHint in common.ts next to the other settings keys. Make-goal links reuse parent.childPage.pickFromLists/pasteSlpGoals.
Validation: make test green (ruff, 867 pytest, 158 vitest), tsc clean. One run of the full vitest saw a timing flake in children.test.tsx 'switches to custom' (passed 3/3 alone and on the full rerun).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added walkthrough and walkthrough_seen household display settings (backend, types, defaults, pytest), a shared useWalkthrough() hook and WalkthroughTip component (web/src/walkthrough.tsx), the child-page next-step panel (make a goal / approve newest draft, Start practice secondary meanwhile), the goal review Next: start practice prompt linking to /kid/:childId, Hide tips, and the Settings reopen checkbox; wording in parent.walkthrough.* and parent.settings.walkthrough*; SPEC 6 and changelog 1.24. Verified with web/src/parent/walkthrough.test.tsx (13 tests), tests/api/test_display_settings.py, and a green make test.
<!-- SECTION:FINAL_SUMMARY:END -->
