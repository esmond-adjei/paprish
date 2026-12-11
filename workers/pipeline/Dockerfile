# syntax=docker/dockerfile:1
FROM python:3.14-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.10 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
COPY packages/schema/pyproject.toml packages/schema/
COPY packages/llm/pyproject.toml packages/llm/
COPY apps/api/pyproject.toml apps/api/
COPY workers/pipeline/pyproject.toml workers/pipeline/
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-workspace --package paprish-pipeline
COPY packages/schema packages/schema
COPY packages/llm packages/llm
COPY workers/pipeline workers/pipeline
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-editable --package paprish-pipeline

FROM python:3.14-slim
RUN useradd --system --uid 1001 app
COPY --from=build /app/.venv /app/.venv
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1
USER app
CMD ["taskiq", "worker", "paprish_pipeline.broker:broker", "paprish_pipeline.tasks"]
