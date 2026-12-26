# ROS and similar installs put their site-packages on PYTHONPATH, which leaks pytest plugins into the venv.
unexport PYTHONPATH

PY_SRC := packages/schema/src packages/llm/src packages/pipeline/src packages/speech/src apps/api/src
PY_TESTS := packages/schema/tests packages/llm/tests packages/pipeline/tests packages/speech/tests apps/api/tests

.PHONY: install up down dev serve desktop desktop-package gen check-gen lint typecheck test check e2e bench eval eval-review models site site-deploy

install:
	uv sync
	pnpm install

# The 250 MB entailment model that checks map points on the CPU, and the 37 MB layout model that reads PDFs.
models:
	uv run python -m paprish_pipeline.rules.nli data/models
	uv run python -m paprish_pipeline.parse.layout data/models

up:
	docker compose up -d --wait

down:
	docker compose down

# API on :8000 and web on :3000, both reloading on save. Ctrl-C stops both.
dev:
	@trap 'kill 0' INT TERM EXIT; \
	uv run uvicorn paprish_api.main:app --reload --port 8000 --timeout-graceful-shutdown 3 & \
	pnpm dev & \
	wait

# For reading rather than coding: the built web app takes a tenth of the dev server's memory and opens pages at once.
serve:
	@trap 'kill 0' INT TERM EXIT; \
	uv run uvicorn paprish_api.main:app --port 8000 --timeout-graceful-shutdown 3 & \
	pnpm serve & \
	wait

# The desktop app in development, on free ports with its own data folder; PAPRISH_DESKTOP_DATA picks another.
desktop:
	pnpm --filter @paprish/desktop dev

# Installers for this OS in apps/desktop/release; downloads are kept in apps/desktop/.cache.
desktop-package:
	pnpm --filter @paprish/desktop package

gen:
	uv run papergraph-export
	pnpm gen:types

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

# Browser tests in the installed Chrome against the dev server (started if not running).
e2e:
	pnpm --filter @paprish/web e2e

# Coverage, faithfulness and glance budget for every map, with the configured eval model; writes eval/reports.
eval:
	uv run python -m paprish_api.evaluate $(ARGS)

eval-review:
	uv run python -m paprish_api.evaluate --review $(ARGS)

# 2,000-node frame-rate benchmark on a production build; writes apps/web/.cache/bench.json.
bench:
	pnpm --filter @paprish/web bench

# The website, offering the installers of the latest GitHub release, which the server fetches itself.
# SITE_HOST is an ssh host running Docker behind Traefik.
SITE_HOST ?= contabo
site:
	node apps/site/build.mts

site-deploy: site
	ssh $(SITE_HOST) mkdir -p paprish-site/downloads
	rsync -r --times --inplace apps/site/deploy/ $(SITE_HOST):paprish-site/
	rsync -r apps/site/dist/downloads/ $(SITE_HOST):paprish-site/next/
	ssh $(SITE_HOST) bash paprish-site/pull.sh
	rsync -r --times --delete apps/site/dist/public $(SITE_HOST):paprish-site/
	ssh $(SITE_HOST) 'cd paprish-site && bash pull.sh prune && docker compose up -d --wait && docker compose exec -T web nginx -s reload'
