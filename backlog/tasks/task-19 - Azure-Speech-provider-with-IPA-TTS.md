---
id: TASK-19
title: Azure Speech provider with IPA TTS
status: To Do
assignee: []
created_date: '2026-11-05 19:30'
updated_date: '2026-11-17 00:42'
labels: []
milestone: m-3
dependencies: []
documentation:
  - doc-1
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Azure Speech behind the speech provider interface (SPEC.md sections 2, 9.2, 17): SSML phoneme alphabet=ipa models for isolation and syllable levels, cached in media/ by text and voice.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Isolation and syllable levels use IPA TTS (Stage 4 done when), with generated audio cached per text and voice and served through the media endpoint
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-109 (2026-11-16): docs/SPEC.md moved into Backlog as doc-1; "SPEC.md section n" above means doc-1 section n.
<!-- SECTION:NOTES:END -->
