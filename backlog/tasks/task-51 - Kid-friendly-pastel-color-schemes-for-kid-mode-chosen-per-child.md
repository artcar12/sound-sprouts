---
id: TASK-51
title: 'Kid-friendly pastel color schemes for kid mode, chosen per child'
status: To Do
assignee: []
created_date: '2026-11-11 16:25'
labels:
  - frontend
  - kid-mode
  - ux
dependencies: []
references:
  - TASK-35.2
priority: medium
ordinal: 59000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner wants kid mode to look more like it was made for a young child: soft pastel colors such as baby blue or pink, picked to suit the child. Today kid mode takes its colors from the interest theme (web/src/kid/themes.ts, e.g. dinosaurs green, vehicles orange) or the stars fallback, and the parent-side styles from TASK-35.2 (soft, playful, calm, plain) deliberately leave kid mode alone. This ticket adds a per-child kid-mode color scheme. The parent picks it; the app never infers it from anything about the child.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Kid mode offers at least five pastel schemes, including pastel blue and pastel pink plus gender-neutral ones (for example mint, lavender, sunny yellow), applied through color tokens to kid-mode backgrounds, buttons, the progress bar and the done screen
- [ ] #2 The scheme is chosen per child in the child form (Practice settings) with a visible swatch for each; the default is a neutral scheme or the current theme colors, never derived from the child's name or anything else
- [ ] #3 Theme stickers and words still follow the child's interests; only the colors change
- [ ] #4 Every scheme passes AA contrast for text and the scoring buttons, and keeps right, close and not-yet clearly distinct (extend web/src/styles.test.ts or a kid-mode equivalent)
- [ ] #5 The choice is stored on the server per child, survives reloads and devices, and is included in the child data export; scheme names and hints come from the text dictionary in both term sets
- [ ] #6 Tests cover the default, saving a scheme, kid mode applying it, and an unknown stored value falling back to the default; SPEC updated
<!-- AC:END -->
