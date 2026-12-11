# 005: Local first, no deployment infrastructure yet

Date: 11 December 2026. Status: decided.

Esmond: Paprish is for local use. Build the code and the features, not deployment infrastructure. Deploy once the core idea is sound.

What that removes from the first M0 cut:

- Docker images for our own apps (api, worker, web). They run natively with hot reload (`make dev`).
- The job queue (Valkey and Taskiq) and the separate worker. The pipeline runs as asyncio tasks inside the API process (`paprish_pipeline.JobRunner`), with progress events kept for SSE.
- S3 storage (SeaweedFS). Files go in `PAPRISH_DATA_DIR`, default `data/`.
- The GitHub Actions workflow. `make check` and lefthook pre-commit hooks are the gate.
- Next.js standalone output and Turborepo.

What stays in containers: Postgres with pgvector and GROBID, because features need them and neither is simple to install natively.

Trade-offs accepted:

- Jobs live in memory, so a restart loses in-flight jobs. When papers are stored (M3), the job record and each stage's output go to Postgres and the data folder, so a failed or interrupted job can be rerun from the last finished stage.
- The API process does the parsing work. CPU-heavy steps run in a thread or process pool so requests stay responsive.

When deployment comes back (M7), the stage functions do not change; only what schedules them does.
