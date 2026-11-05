---
id: TASK-6
title: 'Frontend: OpenAPI types and parent mode'
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
updated_date: '2026-11-05 19:38'
labels: []
milestone: m-0
dependencies:
  - TASK-5
references:
  - docs/SPEC.md
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The parent-facing half of the React app. Implements SPEC.md section 2 (API types via openapi-typescript and openapi-fetch), section 7 (child setup), section 8 (goal review and approve, including the redaction preview), section 17 (parent word recordings, picture uploads, unpicturable-word list) and the frontend registry typing from section 9. Must work in iPad Safari and on a phone.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 API client uses the generated schema.d.ts with openapi-fetch; no hand-written request types
- [ ] #2 Parent can log in, create and edit a child (settings from age defaults, custom on edit; offered new defaults when the child crosses an age band) and pick the approach
- [ ] #3 Parent can create goals by picking from lists or pasting SLP text (with the editable redacted-text preview), review targets, levels, words, age-norm flags and unmapped items, edit, approve, and regenerate (the old draft is archived); parent can maintain the household redaction list
- [ ] #4 Norms, processes, approach defaults and age-norm flags derived from unreviewed reference entries are visibly labeled unreviewed in parent mode (SPEC.md section 2, Clinical review)
- [ ] #5 Parent can record a model per word (MediaRecorder, mp4/aac on iOS Safari) and upload pictures; the unpicturable-word and needs-a-picture pair lists are shown and a word leaves them once a picture is uploaded
- [ ] #6 Frontend activity registry is typed so a backend activity id with no React component is a compile error
- [ ] #7 Layouts work in iPad Safari and on a phone
<!-- AC:END -->
