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

.PHONY: help install dev test lint format pytest web-typecheck web-test types types-check \
	build llm-eval export-reference

help:
	@echo "make install           uv sync + npm ci"
	@echo "make dev               uvicorn --reload on :$(API_PORT) + Vite dev server proxying /api"
	@echo "make test              ruff + pytest + tsc + vitest"
	@echo "make types             regenerate $(SCHEMA_TS) from /openapi.json"
	@echo "make types-check       fail if $(SCHEMA_TS) is out of date (CI)"
	@echo "make build             vite build -> web/dist"
	@echo "make llm-eval          LLM eval harness (TASK-5)"
	@echo "make export-reference  printable reference data export (TASK-2)"

install:
	uv sync --locked
	$(NPM) ci

dev:
	@trap 'kill 0' EXIT INT TERM; \
	uv run uvicorn app.main:create_app --factory --reload --port $(API_PORT) & \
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

types-check: types
	@if [ -n "$$(git status --porcelain -- $(SCHEMA_TS))" ]; then \
		git --no-pager diff -- $(SCHEMA_TS); \
		echo "$(SCHEMA_TS) is out of date or uncommitted: run 'make types' and commit it."; \
		exit 1; \
	fi

build:
	$(NPM) run build

llm-eval:
	@echo "make llm-eval is not implemented until TASK-5 (LLM layer and eval harness)." >&2
	@exit 2

export-reference:
	@echo "make export-reference is not implemented until TASK-2 (reference data)." >&2
	@exit 2
