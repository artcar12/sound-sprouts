---
id: TASK-1
title: Repo scaffold and CI
status: To Do
assignee: []
created_date: '2026-11-05 19:27'
updated_date: '2026-11-05 19:38'
labels: []
milestone: m-0
dependencies: []
references:
  - docs/SPEC.md
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Sets up the skeleton every later step builds in. Implements SPEC.md section 3 (repository layout), section 20 (development workflow: uv, ruff, pytest, Vite, React, TypeScript strict, Vitest, Makefile targets) and the CI half of section 19 (GitHub Actions: lint, tests, OpenAPI types up to date, build). No deploy job yet (that is the deploy step).

Scope: uv-managed Python 3.12 project with ruff and pytest; Vite + React + TS (strict) + Vitest under web/; Makefile targets dev, test, types, llm-eval, export-reference, build; .env.example; .gitignore covering media/, .env, web/dist. Frontend needs Node 20.19+; the machine default is Node 18 on purpose, so put a newer Node on PATH per command and in dev-server config.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Directory layout matches SPEC.md section 3 (app/, content/, migrations/, tests/, web/, docs/, Makefile), with empty packages where later steps fill in code
- [ ] #2 Python 3.12 project managed by uv with dependencies pinned exactly in uv.lock with hashes (section 16 supply chain); ruff configured for lint and format; pytest runs
- [ ] #3 web/ is a Vite + React + TypeScript (strict) project with Vitest; tsc and vitest pass
- [ ] #4 Makefile has targets dev, test, types, llm-eval, export-reference and build; make dev runs uvicorn with reload plus the Vite dev server proxying /api to uvicorn
- [ ] #5 make test passes (ruff + pytest + tsc + vitest)
- [ ] #6 make types regenerates web/src/api/schema.d.ts from /openapi.json, and CI fails if the committed file is out of date
- [ ] #7 GitHub Actions CI runs ruff + pytest, tsc + vitest, the OpenAPI types check, and vite build on push and pull request, with no deploy job
- [ ] #8 .env.example documents the settings from section 16 (LLM_MODEL, LLM_API_KEY, LLM_API_BASE, LLM_MODEL_GOALS, LLM_MODEL_ANALYSIS) and the media path; .gitignore covers media/, .env and web/dist
- [ ] #9 app/main.py is an app factory that mounts /api and serves web/dist as static files with an SPA fallback (unknown non-/api paths return index.html), so one FastAPI process serves the built frontend and the API (SPEC.md sections 2 and 3)
<!-- AC:END -->
