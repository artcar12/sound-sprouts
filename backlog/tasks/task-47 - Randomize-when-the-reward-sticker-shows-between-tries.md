---
id: TASK-47
title: Randomize when the reward sticker shows between tries
status: To Do
assignee: []
created_date: '2026-11-11 16:12'
labels:
  - frontend
  - kid-mode
dependencies: []
priority: low
ordinal: 55000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Kid mode shows a reward sticker on a fixed schedule (every reward_every tries, e.g. every 3rd try for under-4s, see the n % every check in web/src/kid/KidMode.tsx). The owner wants the timing randomized so the child can't predict the next sticker, which keeps practice more engaging than a fixed rhythm. The reward_every setting stays as the average rate parents see in Practice settings.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Within a session the gap between stickers varies randomly around the child's reward_every setting (a variable schedule), instead of landing on every Nth try
- [ ] #2 Over a session the number of stickers stays close to tries divided by reward_every, and no gap is shorter than 1 try or longer than twice reward_every
- [ ] #3 reward_every of 0 (stickers off) still shows no stickers, and the done screen's sticker row still shows every sticker earned
- [ ] #4 The Practice settings wording for the sticker rate says it is on average (text dictionary, both term sets)
- [ ] #5 Vitest covers the schedule with a seeded or injected random source: gap bounds, average rate, stickers off
<!-- AC:END -->
