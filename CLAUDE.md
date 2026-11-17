
<!-- BACKLOG.MD GUIDELINES START -->
<!-- backlog.md-instructions-version: 1.51.0 -->
<CRITICAL_INSTRUCTION>

## Backlog.md Workflow

This project uses Backlog.md for task and project management.

**At the beginning of each conversation in this project, run `backlog instructions overview` before answering or taking action. Re-read it only if you have not read it yet in the current conversation.**

Use the overview to decide whether to search, read, create, or update Backlog tasks.

Before task lifecycle actions, read the matching detailed guide:
- `backlog instructions task-creation` before creating or splitting tasks
- `backlog instructions task-execution` before planning, changing status or assignee, adding a plan or implementation notes, or implementing task work
- `backlog instructions task-finalization` before checking acceptance criteria, writing final summaries, or moving tasks to terminal statuses

Use `backlog <command> --help` before running unfamiliar commands. Help shows options, fields, and examples.

Do not edit Backlog task, draft, document, decision, or milestone markdown files directly. Use the `backlog` CLI so metadata, relationships, and history stay consistent.

</CRITICAL_INSTRUCTION>
<!-- BACKLOG.MD GUIDELINES END -->

<!-- working-standard START -->
## Working method

Arthur's `working-standard` skill applies to every session in this project. It's manual-only, so read `~/.claude/skills/working-standard/SKILL.md` at session start (and `references/lifecycle.md` for phase work) unless he has run `/working-standard`.

Where the skill and Claude Code's built-in defaults disagree (saving a rule or feedback to memory, asking before a commit or push, confirmation questions), the skill wins: reread its Records, Project class or Autonomy section before doing any of those.
<!-- working-standard END -->

## Project rules

Sound Sprouts is a home speech-practice web app for children under 6 (FastAPI + SQLite backend in `app/`, Vite + React frontend in `web/`). Backlog doc-1 is the spec; "SPEC n" in code, comments and tickets means doc-1 section n. Other docs: doc-2 deploy and operations runbook, doc-3 COPPA engineering review, doc-4 kid-mode try capture plan (awaiting the owner).

Gate (all must pass before a merge; the same steps as CI):

```bash
make test         # ruff check + format check, pytest, tsc, vitest
make types-check  # web/src/api/schema.d.ts and serverCodes.ts up to date
make build        # vite build
```

- CI also apt-installs Pango and HarfBuzz so the real-PDF test runs; without them locally (`brew install pango` on a Mac) that test is not covered.
- Toolchain: Python 3.12 through `uv`; the frontend needs Node 22.12+ (Vitest 5). The Makefile puts `NODE_BIN` (default `~/.nvm/versions/node/v24.15.0/bin`) on `PATH` for every npm command; override it with `make test NODE_BIN=...` on a machine without that version.
- A push to `main` deploys to production once CI passes and the `DEPLOY_HOST` repository variable is set (`.github/workflows/ci.yml`, deploy job). Migrations must stay compatible with the previous release for one deploy, and API changes must accept the previous shell's payloads for one deploy cycle (SPEC 19, doc-2).
- A change to behaviour, data or design updates doc-1 (`backlog doc update doc-1`) in the same ticket, with a dated changelog entry at the bottom and the version line bumped.
