---
id: TASK-16
title: Intelligibility probes and rater links
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:30'
updated_date: '2026-11-08 04:45'
labels: []
milestone: m-2
dependencies: []
references:
  - docs/SPEC.md
ordinal: 16000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Weekly intelligibility probes and token rater links (SPEC.md section 13, section 18 rater exception), plus the Intelligibility goal source (section 8 source 4).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A parent records a probe and shares a rater link with an expiring token that exposes only that probe's recording and items; per-item verdicts, transcriptions and rater relation are stored, never a rater name
- [x] #2 Percent of words understood is computed per probe; the Intelligibility goal source proposes patterns from this data
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first (SPEC 20): tests/api/test_intelligibility.py (probe CRUD, recording upload 415/422, items, rater link create/renew/revoke, token gate unknown/expired/revoked 404, no session/CSRF needed, token reaches nothing else, rating stored without a name, percent recomputed from items, delete cascades, source 4 happy path and 409), isolation/login/CSRF sweep entries with rater routes excluded deliberately, engine tests for naming item selection, eval replay case, vitest for the rater page and the parent page.
2. Backend: app/engine/probes.py (item selection), app/api/intelligibility.py (parent routes), app/api/rate.py (token routes, mounted without the CSRF dependency), access-log filter that hides rater tokens, probe audio kind, child delete removes probe recordings, codes in app/messages.py.
3. LLM: task intelligibility (prompt, reply schema with a reason per target), config LLM_MODEL_INTELLIGIBILITY, source 4 route POST /api/children/{id}/goals/from-intelligibility through draft_from_proposal/save_draft, redaction of transcriptions and typed words, eval case + handwritten replay.
4. Frontend: public /rate/:token page outside the session (always plain), parent page /parent/children/:id/intelligibility (record, items, share link, ratings, revoke, delete, goal from ratings), child page section, regenerate path, text keys in both term sets.
5. SPEC 13, 8, 18, 6, 16 + 1.38 changelog; make types; make test; commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions:
- No migration: INTELLIGIBILITY_PROBE, PROBE_RATING and the probe media kind already existed.
- Picture naming items are seed words only (single word, age-appropriate, picturable); household words are left out because the item list is what an outside rater sees. Interest words fill at most half, the rest shuffled, 10 to 20 items (default 15).
- Free talk: the parent types what the child said after recording (PUT items, max 100 words); no rater-only transcription mode.
- Probe is created first so the parent sees the pictures before recording; recording and items are fixed once rated (409 probe_rated).
- A link needs a recording and items; renew issues a new token (old one dies), revoke clears it, delete kills it. Tokens stored raw so the parent can see the link again; unique index lookup plus compare_digest; 256 bits so no rate limit.
- Several raters per link, up to 10 ratings per probe; the parent can delete a rating. Percent per rating and pooled per probe, always recounted from stored verdicts.
- Rater routes have no CSRF check and refuse unknown fields (no name field can be sent). Token hidden in the uvicorn access log; index.html sends no referrer; the recording response sets no-store, nosniff, sandbox CSP and no-referrer.
- Source 4 has its own LLM codes; each target's reason is stored as an intelligibility_reason note and shown as a separate Why section on the review screen. Input: 12 newest rated probes, 15 most practised words, newest confusion analysis process ids, redacted.
- Recording on the parent page is tap to start and stop (a check is too long to hold).
Validation: make test green (ruff clean, 1159 pytest, 417 vitest); make types regenerated schema.d.ts and serverCodes.ts.
Outside the ticket: proxy logs (Caddy, Cloudflare) may keep /rate/<token> paths; the startup integrity check does not cover probe item word ids.

Fix round 1 (review findings, SPEC 1.39):
- HIGH, source 4 practised words: _common_words now skips any bank word (household words included) the child's redactor changes, using the same private() check as items and heard text. Test: practised household words equal to the child's name, a nickname and a listed sibling never reach the prompt.
- MEDIUM, Caddy logs: deploy/caddy/Caddyfile wraps the console encoder in format filter with request>uri regexp "/rate/[^/?#]+" "/rate/[token]", in the site access log and in a new global (runtime) log, since http.log.error and reverse_proxy entries carry the request too. No Caddy binary on this machine, so tests/deploy checks the shape and runs the pattern through Python re; install.sh runs caddy validate on the VM. DEPLOY.md says the filter must be live before any link is shared and how to check. SPEC 18 now leaves only Cloudflare's logs out of scope.
- LOW, typed free-talk words: PUT items refuses words the child's redactor changes, 422 probe_items_private with words (single words, else the shortest run of words for a term of several words, e.g. a two-part sibling name). Text in both term sets; the words hint says the listener sees the typed words.
- LOW, edits under a live link: PUT recording and PUT items answer 409 probe_link_live while an unexpired link exists (after the probe_rated check). The parent page hides recording and the words form while a link is live and says to stop the link first; an expired link unlocks again.
- LOW, tests: source 4 replaces_goal_id naming a sibling's or another household's draft is 404 with no LLM call and the draft untouched; the child-delete test now rates the probe and asserts the file is gone from disk and the ratings are deleted.
- rated_free_talk test helper no longer types the child's name (now refused); it types a word and puts it on the redaction list after the rating, so the late-redaction path stays covered.
Validation: make test green (ruff, 1164 pytest, tsc, 420 vitest); make types regenerated schema.d.ts and serverCodes.ts.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Intelligibility probes (naming and free talk), rater links with an expiring token and a public plain-words rater page, per-rating and per-probe percent understood, and goal source 4 (POST /api/children/{id}/goals/from-intelligibility, new LLM task intelligibility with eval cases and handwritten replays). SPEC 6, 8, 13, 16, 18 and 1.38. Verified with tests/api/test_intelligibility.py, the isolation sweeps (rater routes excluded deliberately and token-gate tests added), tests/engine/test_probes.py, eval replay tests and vitest parent/intelligibility.test.tsx; make test green.
<!-- SECTION:FINAL_SUMMARY:END -->
