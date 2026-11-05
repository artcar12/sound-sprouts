---
id: TASK-7
title: 'Frontend: kid mode'
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
labels: []
milestone: m-0
dependencies:
  - TASK-6
references:
  - docs/SPEC.md
ordinal: 7000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The child-facing practice screens. Implements SPEC.md section 9.1 (minimal pairs flow), 9.2 (say it), section 10 (session flow, one-handed parent scoring, child-facing feedback rules, parent gate, rewards, batched attempts with client UUIDs) and the audio rules in section 17 (tap-to-play, iOS speechSynthesis priming). Must work in iPad Safari and on a phone.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Session start tap primes speechSynthesis; models play only on tap, using the parent recording when one exists, otherwise browser TTS
- [ ] #2 say_it and minimal_pairs components follow sections 9.1 and 9.2, including the minimal pairs mismatch path (show the picture the child asked for, error type from the pair's process)
- [ ] #3 Three large one-handed scoring buttons (correct, close, not yet) at the bottom edge, with an optional error-type second tap; child-facing feedback is only praise or neutral encouragement and no failure sound plays
- [ ] #4 Attempts are posted in batches with client UUIDs and retried when offline; the session ends at the attempt goal or time limit
- [ ] #5 Kid mode hides navigation behind the parent gate (2-second press-and-hold plus an adult question); rewards every reward_every attempts plus an end-of-session reward, themed by interests
- [ ] #6 A parent can set up the child, approve targets, and run a say-it or minimal pairs session on a phone or iPad with every attempt logged (Stage 1 done when, verified against a local build)
<!-- AC:END -->
