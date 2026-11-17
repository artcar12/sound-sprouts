---
id: TASK-109
title: Adopt the unified workflow
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-16 23:37'
updated_date: '2026-11-17 01:13'
labels: []
dependencies: []
ordinal: 117000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Bring this repo onto the unified workflow (claude-skills: skills/working-standard, docs/workflow-audit/decisions.md). Follow the migration steps in claude-skills templates/project/README.md: backlog config, CLAUDE.md as Backlog block + working-standard block + project-only rules, AGENTS.md pointer, .agent-runs/ and .claude/worktrees/ in .gitignore, spec/plan/ADRs/handoff files imported into Backlog (spec as doc-1), load-bearing Claude memory moved into Backlog or CLAUDE.md, repo-local git-sync hooks removed once the git-sync mod is on every machine.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 CLAUDE.md, AGENTS.md, .gitignore and backlog config match the template
- [x] #2 Any spec or plan is Backlog doc-1 and the file is gone; ADRs are decisions; no handoff file
- [ ] #3 No load-bearing project rules left in Claude memory on either machine
- [x] #4 Gate green, merged and pushed
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Backlog config already matches (statuses, remote_operations, check_active_branches); keep prefix task.
2. Import docs/SPEC.md as doc-1, docs/DEPLOY.md as doc-2, docs/COPPA.md as doc-3, docs/plans/kid-mode-try-capture.md (still live: awaiting the owner) as doc-4, rewriting file-path cross-references to doc ids; add a SPEC 1.90 changelog entry. Delete docs/.
3. Update path references in code, deploy scripts, CI and tests (docs/X.md to Backlog doc-N). Bare 'SPEC N' references stay: SPEC means doc-1, stated in CLAUDE.md.
4. Open tickets: swap the docs/SPEC.md reference for doc-1 and note the moves on TASK-22 and TASK-39.
5. CLAUDE.md: Backlog block, working-standard block, project rules (gate, Node, doc map). AGENTS.md pointer. .gitignore lines; drop the duplicate lines from .git/info/exclude.
6. Claude memory (Mac): review; not project rules.
7. Gate (CI steps), fresh-context review, merge --no-ff, push, CI green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Docs: SPEC -> doc-1 (1.90 changelog entry), DEPLOY -> doc-2, COPPA -> doc-3, docs/plans/kid-mode-try-capture.md -> doc-4 (still live: awaiting the owner's privacy call, TASK-39 AC #2; kept as a doc because backlog decisions take no body through the CLI). docs/ deleted; 66 files' path references rewritten to doc ids. Bare 'SPEC n' references kept (hundreds of them); CLAUDE.md says SPEC n = doc-1 section n. Open tickets TASK-19, 22-29 now list doc-1 instead of docs/SPEC.md; TASK-22 and TASK-39 got a note mapping the old paths. Closed tickets left as history.
Backlog config already matched (statuses, remote_operations, check_active_branches); prefix stays task. Backlog block already at 1.51.0. No ADRs, handoff files or bin/claude-hooks in the repo. .git/info/exclude: dropped its .agent-runs/ and .claude/worktrees/ lines (now in .gitignore).
Claude memory, Mac (~/.claude/projects/-Users-arthurcarroll-Projects-sound-sprouts/memory): two feedback files (one-chip-per-handoff, needs-you-queue-reporting) about coordinating child sessions. No project rules; they are Arthur's general orchestration preferences, so they were left in place (moving them to global config is outside this repo). Latitude memory for this project not checked from the Mac: next Latitude session, look in ~/.claude/projects/*sound-sprouts*/memory.

Review round 1 (fresh-context subagent): no blocking defects. Fixed: notes on TASK-19, 23-29 mapping SPEC.md to doc-1; litestream.yml wording; CLAUDE.md now says CI apt-installs Pango for the PDF test and deploy needs DEPLOY_HOST. Not fixed: backlog/milestones/m-0..m-4 say 'SPEC.md section 21'; the CLI has no milestone edit and the files must not be hand-edited, CLAUDE.md's SPEC = doc-1 rule covers it.

Gate (2026-11-16, Mac, load avg 40-90 from parallel sessions): ruff check + format clean; pytest 1482 passed; tsc clean; vitest 931/931 passed with --maxWorkers=2 (full-parallel runs hit one load timeout in kidmode.test.tsx and one worker-spawn timeout, both passing on rerun; no TS code changed); make types-check clean; make build OK.

Merged to main (2e48d33, --no-ff) and pushed 2026-11-16. CI run 43992940026: ci job green. deploy job: release 20261117T011226Z-2e48d3358e4c switched, migrated, restarted and reported healthy, then failed pruning old release 20261111T200440Z-9db94fcb76ab (rm: Permission denied on __pycache__/*.pyc written by the service user; deploy/release.sh:99). Pre-existing release-script bug, not this change; every deploy will go red at the prune step until it is fixed (follow-up session proposed).
Main checkout: an untracked AGENTS.md (a stale copy of the Backlog block) blocked the merge; moved to the session scratchpad, superseded by the tracked pointer.
Still open: AC #3 Latitude half. Next session on the Latitude: check ~/.claude/projects/*sound-sprouts*/memory for project rules, move any into doc-1/CLAUDE.md, delete them, then check AC #3 and mark Done. Mac half done (no project rules there).
<!-- SECTION:NOTES:END -->
