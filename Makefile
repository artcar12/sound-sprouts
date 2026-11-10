# Sound Sprouts dev tasks (SPEC.md section 20).
#
# The machine's default Node is 18 on purpose; the frontend needs Node 22.12+ (Vitest 5).
# NODE_BIN is prepended to PATH for every node/npm command when it exists. Override it
# (e.g. `make test NODE_BIN=/path/to/node/bin`), or leave it pointing nowhere to use the
# Node already on PATH, as CI does.

NODE_BIN ?= $(HOME)/.nvm/versions/node/v24.15.0/bin
ifneq ($(wildcard $(NODE_BIN)/node),)
NODE_PATH_PREFIX := PATH="$(NODE_BIN):$$PATH"
endif
NPM := $(NODE_PATH_PREFIX) npm --prefix web

API_PORT ?= 8000
OPENAPI_JSON := build/openapi.json
SCHEMA_TS := web/src/api/schema.d.ts
CODES_TS := web/src/api/serverCodes.ts

.PHONY: help install dev test lint format pytest web-typecheck web-test types types-check \
	build llm-eval export-reference migrate migration seed add-member

help:
	@echo "make install           uv sync + npm ci"
	@echo "make dev               migrate, then uvicorn --reload on :$(API_PORT) (insecure cookie, local http) + Vite proxying /api"
	@echo "make migrate           alembic upgrade head on DATABASE_URL"
	@echo "make migration MSG=..  autogenerate a migration from the models"
	@echo "make seed              create a household + login (SEED_EMAIL/SEED_HOUSEHOLD/SEED_PASSWORD or prompts)"
	@echo "make add-member        add a login to an existing household (HOUSEHOLD/EMAIL/ROLE, SEED_PASSWORD or prompts)"
	@echo "make test              ruff + pytest + tsc + vitest"
	@echo "make types             regenerate $(SCHEMA_TS) from /openapi.json and $(CODES_TS)"
	@echo "make types-check       fail if $(SCHEMA_TS) is out of date (CI)"
	@echo "make build             vite build -> web/dist"
	@echo "make llm-eval MODEL=.. LLM eval, live: precision/recall per model (needs LLM_API_KEY)"
	@echo "make llm-eval REPLAY=.. LLM eval against recorded replies (no network)"
	@echo "make export-reference  Markdown tables of norms, processes and approaches for the SLP"

install:
	uv sync --locked
	$(NPM) ci

dev: migrate
	@trap 'kill 0' EXIT INT TERM; \
	COOKIE_SECURE=false uv run uvicorn app.main:create_app --factory --reload --port $(API_PORT) & \
	API_PORT=$(API_PORT) $(NPM) run dev & \
	wait

test: lint pytest web-typecheck web-test

lint:
	uv run ruff check .
	uv run ruff format --check .

format:
	uv run ruff check --fix .
	uv run ruff format .

pytest:
	uv run pytest

web-typecheck:
	$(NPM) run typecheck

web-test:
	$(NPM) run test

types:
	@mkdir -p $(dir $(OPENAPI_JSON))
	uv run python scripts/export_openapi.py > $(OPENAPI_JSON)
	$(NPM) run types
	uv run python scripts/export_server_codes.py

types-check: types
	@if [ -n "$$(git status --porcelain -- $(SCHEMA_TS) $(CODES_TS))" ]; then \
		git --no-pager diff -- $(SCHEMA_TS) $(CODES_TS); \
		echo "$(SCHEMA_TS) or $(CODES_TS) is out of date or uncommitted: run 'make types' and commit it."; \
		exit 1; \
	fi

build:
	$(NPM) run build

# Live: MODEL="provider/a provider/b" (add RECORD=1 to save replies under evals/recordings).
# Replay: REPLAY=evals/recordings/<name> (several dirs allowed). See scripts/llm_eval.py.
llm-eval:
	@if [ -z "$(MODEL)$(REPLAY)" ]; then \
		echo 'usage: make llm-eval MODEL="provider/model ..." [RECORD=1] | REPLAY=evals/recordings/<name>' >&2; \
		exit 2; \
	fi
	uv run python scripts/llm_eval.py $(foreach m,$(MODEL),--model "$(m)") \
		$(foreach r,$(REPLAY),--replay "$(r)") $(if $(RECORD),--record)

migrate:
	uv run alembic upgrade head

migration:
	@if [ -z "$(MSG)" ]; then echo 'usage: make migration MSG="what changed"' >&2; exit 2; fi
	uv run alembic revision --autogenerate -m "$(MSG)"
	uv run ruff format migrations

# Credentials are never in the repo: pass EMAIL= and HOUSEHOLD= (or SEED_EMAIL/SEED_HOUSEHOLD in
# the environment); the password comes from SEED_PASSWORD or an interactive prompt.
seed: migrate
	uv run python scripts/seed.py $(if $(HOUSEHOLD),--household "$(HOUSEHOLD)") $(if $(EMAIL),--email "$(EMAIL)")

# Add a second login to an existing household (TASK-46). HOUSEHOLD is the household id,
# EMAIL the new member's email, ROLE either member (default) or owner. The password comes
# from SEED_PASSWORD or an interactive prompt.
add-member: migrate
	uv run python scripts/add_member.py $(if $(HOUSEHOLD),--household "$(HOUSEHOLD)") $(if $(EMAIL),--email "$(EMAIL)") $(if $(ROLE),--role "$(ROLE)")

export-reference:
	@uv run python scripts/export_reference.py
