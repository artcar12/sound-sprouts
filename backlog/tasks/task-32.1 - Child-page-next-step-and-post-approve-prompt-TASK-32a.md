---
id: TASK-32.1
title: Child page next step and post-approve prompt (TASK-32a)
status: To Do
assignee: []
created_date: '2026-11-07 18:31'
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
- [ ] #1 On the child page, a child with no approved goal and no draft goal shows a next-step panel at the top saying the next step is to make a goal, with links straight to Pick from lists (/parent/children/:id/goals/new) and Paste SLP goals (/parent/children/:id/goals/paste); while it shows, Start practice is not the primary button
- [ ] #2 A child with a draft goal but no approved goal shows the panel saying to check and approve the draft, linking to the newest draft's review page
- [ ] #3 A child with an approved goal shows no next-step panel, and Start practice is the primary button again
- [ ] #4 On the goal review screen, an approved goal (right after Approve, and when opened later) shows a Next: start practice prompt with a link to kid mode for that goal's child (/kid/:childId)
- [ ] #5 Household display settings gain walkthrough (bool, default true) and walkthrough_seen (list of step ids, default empty, only 'scoring' accepted for now); missing keys read as defaults with no migration, a PATCH changes only the keys sent and refuses an unknown step id; types regenerated with make types; frontend defaults updated in web/src/session.tsx and web/src/test/render.tsx
- [ ] #6 Each prompt's explaining line (why the step is needed) is a getting-started tip with a Hide tips link; Hide tips saves walkthrough false and the tips disappear at once on every screen, while the prompt titles and links stay
- [ ] #7 Settings, Display section, has a Getting-started tips checkbox bound to walkthrough; turning it on saves walkthrough true and clears walkthrough_seen, so the tips (including one-time ones) show again
- [ ] #8 A reusable tip component and a hook over the household display settings (on, seen(step), markSeen(step), hide) exist for TASK-32.2 to use
- [ ] #9 All new wording is dictionary keys (parent.walkthrough.* in a new web/src/text/parent/walkthrough.ts spread into common, parent.settings.walkthrough*), none inline; text.test.tsx passes
- [ ] #10 Tests: vitest for the no-goal panel and its links, the draft-only panel, no panel with an approved goal, the post-approve prompt and its link, tips hidden with walkthrough off (a walkthroughOff() helper in web/src/test/render.tsx) while prompts stay, Hide tips PATCH and immediate hide, the Settings checkbox and its reopen PATCH; pytest for the two keys' defaults, patching and the unknown-step refusal; make test passes
- [ ] #11 SPEC section 6 lists the two keys, with a changelog entry
<!-- AC:END -->
