---
id: TASK-47
title: Randomize when the reward sticker shows between tries
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:12'
updated_date: '2026-11-11 17:38'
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
- [x] #1 Within a session the gap between stickers varies randomly around the child's reward_every setting (a variable schedule), instead of landing on every Nth try
- [x] #2 Over a session the number of stickers stays close to tries divided by reward_every, and no gap is shorter than 1 try or longer than twice reward_every
- [x] #3 reward_every of 0 (stickers off) still shows no stickers, and the done screen's sticker row still shows every sticker earned
- [x] #4 The Practice settings wording for the sticker rate says it is on average (text dictionary, both term sets)
- [x] #5 Vitest covers the schedule with a seeded or injected random source: gap bounds, average rate, stickers off
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Add web/src/kid/stickerSchedule.ts: a pure helper stickerSchedule(every, random = Math.random) returning isDue(n) for the nth scored try. Tries are split into blocks of reward_every; each block gets exactly one sticker at a random position (1 + floor(random() * every)), drawn lazily per block and cached. Gaps are then 1 to 2*every - 1, the mean gap is exactly every, and after n tries the count is floor(n/every) or one more. every <= 0 never fires. random() near 1 reproduces the old every-Nth schedule.
2. KidMode.tsx: hold the schedule in a ref, made fresh on session start and remade if reward_every changes; replace n % every === 0 with schedule(n). Goal/time-limit ending and the done screen's sticker row stay as they are.
3. kidmode.test.tsx: pin Math.random high in the sticker tests so their positions stay deterministic.
4. Text: parent.childForm.reward and parent.settingsList.rewardValue (common part, shared by both term sets) say on average; update the tests that match the old label.
5. stickerSchedule.test.ts: seeded random source, gap bounds, average rate over long runs, stickers off, deterministic block bounds.
6. docs/SPEC.md Rewards (10) and changelog 1.62; make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented web/src/kid/stickerSchedule.ts (one sticker on a random try per block of reward_every, random injectable, drawn lazily per block). KidMode keeps it in a ref, reset on session start and remade if reward_every changes; goal and time-limit ending unchanged, so the done screen's sticker row still lists every sticker earned. kidmode.test.tsx mocks the schedule to the block's last try (old every-Nth positions) so its sticker assertions stay deterministic. Wording: the sticker strings are in the common part of the dictionary (parent.childForm.reward, parent.settingsList.rewardValue), which both term sets share, so one change covers both; no plain/clinical keys hold sticker wording. SPEC 1.62: Rewards (10), tests list (20), changelog.

Verification (machine load average near 200 from other sessions): ruff clean, pytest 1460 passed, tsc clean (after npm ci in this worktree), vitest 608 passed with 2 failures in untouched files (parent/settings.test.tsx 'are hidden by default' timed out at 5000 ms, parent/words.test.tsx could not find an article in time); rerun of those plus kidmode and stickerSchedule tests: 4 files, 49 tests passed. Default make web-test also hit 'Failed to start forks worker' under that load; vitest with --maxWorkers=2 ran.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Kid mode's reward sticker now comes on a variable schedule instead of every Nth try. New pure helper web/src/kid/stickerSchedule.ts (injectable random source) splits scored tries into blocks of reward_every and puts one sticker on a random try in each block: gaps run 1 to 2*reward_every-1 tries and average reward_every, and after n tries the count is floor(n/reward_every) or one more; reward_every 0 shows none. KidMode.tsx holds the schedule in a ref, reset per session and remade if reward_every changes; goal, time-limit ending and the done screen's sticker row are unchanged. Practice settings wording (common dictionary, shared by both term sets) says on average. SPEC 1.62 (10, 20, changelog).

Verified: stickerSchedule.test.ts (seeded random: gap bounds, count within one of tries/reward_every at every try, long-run average, varying gaps, stickers off, every try at 1); kidmode.test.tsx sticker and done-screen tests with the schedule pinned to the old positions; children.test.tsx and text.test.tsx on the new wording. ruff clean, pytest 1460 passed, tsc clean, vitest 608 passed with 2 load timeouts in untouched files that passed on rerun. Reviewer session: PASS.
<!-- SECTION:FINAL_SUMMARY:END -->
