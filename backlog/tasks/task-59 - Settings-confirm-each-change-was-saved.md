---
id: TASK-59
title: 'Settings: confirm each change was saved'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:43'
updated_date: '2026-11-11 19:16'
labels:
  - frontend
  - ux
dependencies: []
priority: low
ordinal: 67000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 9). Display choices save instantly with no confirmation, and the retention setting needs a Save that appears late, so parents can't tell what took effect.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each instantly-saved setting shows a short Saved status after it changes, and an error if it fails
- [x] #2 Settings that need an explicit Save say so before the parent leaves the field
- [x] #3 Vitest covers saved and failed states
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Add a reusable save-status piece (web/src/parent/SaveStatus.tsx): useFieldSave(action) tracks which field was last changed and whether it saved; SaveStatus renders a polite live 'Saved.' line or that field's error banner, next to the control.
2. SettingsPage display controls (badges, tips, terms, look): route each onChange through the hook keyed by field, render SaveStatus under each; drop the single section-bottom error banner in favour of per-field errors. No restructuring (TASK-50 adds a control in parallel).
3. Retention: a standing hint that the choice needs Save, shown from the start; when the pick differs from the stored value, an 'Not saved yet' line beside the Save button. Keep the existing Save/confirm flow and saved banner.
4. Text keys additive in text/common.ts (parent.settings.saved) and text/parent/dataRights.ts (retentionNeedsSave, retentionUnsaved).
5. Vitest: saved and failed states for display controls, retention hint and unsaved line; make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented: web/src/parent/SaveStatus.tsx (useFieldSave + SaveStatus). Each display control (badges, tips, terms, look) now shows a 'Saved.' live status or its own error banner right after it; the old single error banner at the bottom of the Display section is gone. The status region stays mounted and is visually hidden while empty (.save-status in styles.css) so screen readers announce it. Retention: a standing hint ('takes effect only when you press Save', linked by aria-describedby) and a 'Not saved yet' notice while the pick differs from the stored value; Save/confirm flow unchanged. Text keys added: parent.settings.saved, parent.dataRights.retentionNeedsSave, retentionUnsaved. Tests: settings.test.tsx (saved moves with the latest change, failed shows error at that field, no Saved), data-rights.test.tsx (hint, unsaved notice, cleared after save). make test: ruff and 1460 pytest pass, tsc pass; vitest hit worker-start timeouts from machine load, so reran with --maxWorkers=1 until every file ran: all 39 files pass. Saved status stays until the next change (no auto-hide timer); reviewer may want a fade.

Review PASS (nits). Added SPEC changelog 1.67 (version line bumped; coordinator renumbers). Merged main: one conflict in text/common.ts (kept parent.settings.saved and TASK-50's intro keys); TASK-50's IntroSection sits beside the settings sections unchanged (a one-shot action, not a setting, so no Saved status). After merge: tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on settings, data-rights, styles (249 passed) and intro, terms, style, walkthrough, install, kidmode (81 passed), no Errors line. Nit not taken: Saved. still stays until the next change rather than clearing itself.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Instantly-saved display settings (review labels, tips, terms, look) now show a short Saved. live status, or their own error banner, next to the control that changed, via a reusable useFieldSave/SaveStatus (web/src/parent/SaveStatus.tsx). Recording retention says up front that a choice takes effect only on Save and flags an unsaved pick. Verified by new vitests in settings.test.tsx (saved follows the latest change; failed shows the error at that control, no Saved) and data-rights.test.tsx (hint, unsaved notice, cleared after save); make test ruff, pytest, tsc pass, and every vitest file passes with --maxWorkers=1. SPEC changelog 1.67.
<!-- SECTION:FINAL_SUMMARY:END -->
