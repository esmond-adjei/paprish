# ROS and similar installs put their site-packages on PYTHONPATH, which leaks pytest plugins into the venv.
unexport PYTHONPATH

PY_SRC := packages/schema/src packages/llm/src apps/api/src workers/pipeline/src
PY_TESTS := packages/schema/tests packages/llm/tests apps/api/tests workers/pipeline/tests

.PHONY: install gen check-gen lint typecheck test check up down logs

install:
	uv sync
	pnpm install

gen:
	uv run papergraph-export
	pnpm --filter @paprish/web gen:types

check-gen: gen
	git diff --exit-code -- packages/schema/*.schema.json apps/web/src/types/ \
	  || (echo "Generated files are stale. Run 'make gen' and commit." && exit 1)

lint:
	uv run ruff check .
	uv run ruff format --check .
	pnpm lint

typecheck:
	uv run mypy $(PY_SRC) $(PY_TESTS)
	pnpm typecheck

test:
	uv run pytest
	pnpm test

check: lint typecheck test check-gen

up:
	docker compose up -d --build --wait

down:
	docker compose down

logs:
	docker compose logs -f --tail=100
