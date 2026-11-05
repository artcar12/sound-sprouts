---
id: TASK-1
title: Repo scaffold and CI
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:27'
updated_date: '2026-11-05 19:49'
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
- [x] #1 Directory layout matches SPEC.md section 3 (app/, content/, migrations/, tests/, web/, docs/, Makefile), with empty packages where later steps fill in code
- [x] #2 Python 3.12 project managed by uv with dependencies pinned exactly in uv.lock with hashes (section 16 supply chain); ruff configured for lint and format; pytest runs
- [x] #3 web/ is a Vite + React + TypeScript (strict) project with Vitest; tsc and vitest pass
- [x] #4 Makefile has targets dev, test, types, llm-eval, export-reference and build; make dev runs uvicorn with reload plus the Vite dev server proxying /api to uvicorn
- [x] #5 make test passes (ruff + pytest + tsc + vitest)
- [x] #6 make types regenerates web/src/api/schema.d.ts from /openapi.json, and CI fails if the committed file is out of date
- [x] #7 GitHub Actions CI runs ruff + pytest, tsc + vitest, the OpenAPI types check, and vite build on push and pull request, with no deploy job
- [x] #8 .env.example documents the settings from section 16 (LLM_MODEL, LLM_API_KEY, LLM_API_BASE, LLM_MODEL_GOALS, LLM_MODEL_ANALYSIS) and the media path; .gitignore covers media/, .env and web/dist
- [x] #9 app/main.py is an app factory that mounts /api and serves web/dist as static files with an SPA fallback (unknown non-/api paths return index.html), so one FastAPI process serves the built frontend and the API (SPEC.md sections 2 and 3)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: tests/test_app.py (factory builds, /api/health 200, SPA fallback with tmp web/dist, unknown /api/* is JSON 404, missing dist is a clear error) and a Vitest smoke test in web/.
2. Python: pyproject.toml (uv, Python 3.12, fastapi, uvicorn, pydantic-settings; dev: pytest, httpx, ruff), uv lock with hashes, ruff config. app/config.py (pydantic-settings: LLM_* vars, MEDIA_DIR, WEB_DIST_DIR), app/main.py create_app(), app/api router with /health, empty packages per SPEC section 3.
3. scripts/export_openapi.py dumps create_app().openapi() to stdout without a server.
4. web/: Vite + React + TS strict + Vitest, openapi-fetch client, openapi-typescript dev dep, Vite proxy /api -> uvicorn.
5. Makefile: dev, test, types, types-check, llm-eval/export-reference placeholders (exit 1), build; NODE_BIN override for Node 24 per command.
6. .env.example, .gitignore, .github/workflows/ci.yml (ruff+pytest, tsc+vitest, types diff check, vite build; no deploy).
7. Verify make test, make types (no diff), make build; check ACs; commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions (spec did not settle these):
- /api is included as an APIRouter prefix (app/api/__init__.py api_router), not a mounted sub-app, so /api routes appear in the root /openapi.json that make types reads. A catch-all /api/{rest:path} for all methods returns JSON 404 so unknown API paths never fall through to the SPA.
- SPA fallback is a GET/HEAD catch-all route reading settings.web_dist_dir at request time: an existing file under dist is served (path resolved and kept inside dist), anything else gets index.html. If web/dist is not built, non-/api paths return 404 with a 'run make build' message, so tests and make types work without a frontend build.
- Settings (app/config.py, pydantic-settings, reads .env): LLM_MODEL (empty = LLM not configured), LLM_API_KEY (SecretStr), LLM_API_BASE, LLM_MODEL_GOALS, LLM_MODEL_ANALYSIS, MEDIA_DIR (default <repo>/media), WEB_DIST_DIR (default <repo>/web/dist). Env var name MEDIA_DIR chosen here. No DATABASE_URL yet: TASK-4 adds it with the data model.
- OpenAPI export: scripts/export_openapi.py prints create_app().openapi() (sorted keys) to stdout with no server; make types writes it to build/openapi.json (gitignored) and runs openapi-typescript into web/src/api/schema.d.ts (committed). make types-check fails if git status shows the schema modified or untracked after regeneration; CI runs it.
- Health route has operation_id getHealth and a Health response model so the schema has a typed component.
- Python deps pinned exactly in pyproject (==) and in uv.lock with sha256 hashes. Runtime: fastapi, pydantic-settings, uvicorn[standard]. Dev: httpx, pytest, ruff. pyproject is a non-package uv project (tool.uv.package = false).
- Starlette now warns that TestClient should use httpx2; kept httpx (what FastAPI's TestClient documents) and filtered that one warning in pytest config. Revisit on upgrade.
- ruff 0.17 formats Python code blocks inside Markdown, which rewrote docs/SPEC.md; docs/ and backlog/ are excluded from ruff (reverted the SPEC change). Ruff rules: E, W, F, I, B, UP, SIM, RUF; line length 100.
- Frontend: exact versions via web/.npmrc save-exact and engine-strict; package-lock.json carries integrity hashes. TypeScript 5.9.3, not 7.x, because openapi-typescript 7.13 peers on typescript ^5. Vitest 5 needs Node 22.12+, so web engines is ^22.12 || >=24 and CI uses Node 24. Picked releases a week or more old where a newer one was days old (vite 8.3.5, vitest 5.0.5).
- tsconfig is a single strict config (strict plus noUncheckedIndexedAccess, exactOptionalPropertyTypes, verbatimModuleSyntax, noUnused*). make web-typecheck runs tsc --noEmit.
- Vitest smoke test uses react-dom/server renderToString, so no jsdom or Testing Library yet; frontend tickets add them when they need DOM tests.
- Makefile: NODE_BIN defaults to ~/.nvm/versions/node/v24.15.0/bin and is prepended to PATH only if that node exists, so CI (Node on PATH) needs no override. make dev runs uvicorn --factory --reload on API_PORT (default 8000) and Vite on 5173 proxying /api to it, and kills both on exit. Extra targets: install, lint, format, pytest, web-typecheck, web-test, types-check. llm-eval and export-reference print a 'not implemented until TASK-5 / TASK-2' message and exit 2; test does not depend on them.
- CI: one job, single ubuntu-24.04 runner, steps in section 19 order (ruff + pytest, tsc + vitest, types check, vite build), on push and pull_request, permissions contents: read, no deploy job. Actions pinned by major tag (checkout@v4, setup-uv@v6, setup-node@v4); TASK-8 can pin by SHA when it adds the deploy key.
- Empty packages: app/{api,models,reference,engine,engine/schedulers,engine/activities,llm,speech,pictures,reports} and tests/ have __init__.py; content/, content/words/, migrations/, web/src/{activities,kid,parent} hold .gitkeep. Alembic is not initialized (TASK-4).

Validation: make test (ruff check + format check, 9 pytest, tsc, 2 vitest) passes; make types regenerates with no diff; make build produces web/dist; make dev verified with curl (Vite :5173 /api/health -> uvicorn 200; uvicorn /parent -> built index.html); make web-test/web-typecheck pass with NODE_BIN=/nonexistent and Node 24 on PATH (CI path); uv sync --locked passes; make llm-eval and make export-reference exit 2 with their messages; git check-ignore confirms media/, .env, web/dist, build/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Scaffolded the repo per SPEC sections 3, 19 and 20: uv-managed Python 3.12 project (exact pins, hashed uv.lock, ruff, pytest), FastAPI app factory with /api router, /api/health, JSON 404 for unknown /api paths and web/dist SPA fallback; Vite + React + strict TS + Vitest under web/ with an openapi-fetch client on generated schema.d.ts; Makefile (dev, test, types, types-check, build, llm-eval and export-reference placeholders); .env.example; .gitignore; GitHub Actions CI with the four section 19 checks and no deploy. Verified with make test, make types (no diff), make build, a live make dev check through the Vite proxy, and the CI Node path.
<!-- SECTION:FINAL_SUMMARY:END -->
