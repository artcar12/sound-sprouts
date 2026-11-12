---
id: TASK-87
title: Opaque sticker reward with a visible prompt
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 19:05'
updated_date: '2026-11-12 01:36'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 95000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 5), from screenshots 26. The speaker, model word and faded score buttons show through behind the sticker, and 'Sticker!' overlaps the speaker. 'Tap to keep going' exists only as an aria-label. Files: kid/KidMode.tsx reward markup, styles.css .reward.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The reward has an opaque backdrop or card; nothing from the activity shows through
- [ ] #2 Sticker and caption have their own space
- [ ] #3 A visible 'Tap to keep going' line is shown
- [ ] #4 Tests cover the change; make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. KidMode.tsx: wrap the reward's sticker and caption in a .reward-card and add a visible .reward-prompt line (new common key kid.reward.prompt); keep the button's accessible name.
2. styles.css: .reward backdrop opaque (var(--theme-bg), the kid screen's own background) instead of 85% card color; .reward-card an opaque white card with its own padding and gap so sticker, caption and prompt each have their own space; sticker sized to fit.
3. Tests: styles.test.ts (child-facing list gets the new classes; backdrop and card opaque), kidmode.test.tsx (visible prompt inside the reward, sticker and caption inside the card).
4. SPEC 10 Rewards line + changelog entry.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Reward overlay (.reward) now uses var(--theme-bg), opaque, so a pastel scheme or interest theme colors it and nothing behind shows through. Sticker, caption and a new visible prompt (common key kid.reward.prompt, Tap to keep going) sit in a .reward-card (white, column, 16px gap); sticker clamp lowered to 96px..200px so the card fits short screens. The button keeps its aria-label (Sticker! Tap to keep going), which contains both visible lines. Tests: styles.test.ts (new child-facing classes; opaque backdrop and card), kidmode.test.tsx (prompt, caption and sticker inside the card). SPEC 10 Rewards + changelog 1.83. Not checked in a real browser (no backend run); verified by tsc, vitest (styles, kidmode, text, gatepause, colors: 396 passed) and ruff.
<!-- SECTION:NOTES:END -->
