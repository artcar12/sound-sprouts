---
id: TASK-109
title: Adopt the unified workflow
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-16 23:37'
updated_date: '2026-11-17 00:35'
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
- [ ] #1 CLAUDE.md, AGENTS.md, .gitignore and backlog config match the template
- [ ] #2 Any spec or plan is Backlog doc-1 and the file is gone; ADRs are decisions; no handoff file
- [ ] #3 No load-bearing project rules left in Claude memory on either machine
- [ ] #4 Gate green, merged and pushed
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
