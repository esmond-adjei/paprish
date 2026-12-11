# 004: Model selection across providers

Date: 11 December 2026. Status: decided.

Esmond asked for a model selector so the pipeline is not tied to one API, with the default on his own server at `http://ollama-server.home:11434/v1` (Ollama).

Design, in `packages/llm`:

- Models are named `provider:model`, split on the first colon, so `local:qwen4:35b-a3b` keeps its tag.
- Each pipeline stage (section, synthesis, references, verify) has its own model, effort and token limit. Settings come from env vars with the `PAPRISH_LLM_` prefix and `__` nesting, and env values merge over the defaults instead of replacing them.
- A per-call override wins over settings, ready for a per-paper or per-user choice in the UI.
- Two adapter kinds cover the field. `anthropic` uses the native SDK, so prompt caching, `effort`, adaptive thinking, server-side refusal fallbacks and Message Batches keep working; Claude never goes through an OpenAI-compatible shim. `openai_compatible` covers OpenAI, Ollama, OpenRouter, vLLM and similar servers through structured outputs on chat completions.
- Both adapters take a Pydantic output model and return a validated object plus usage (including cache reads) and the model that actually served the call. Refusals and truncation raise typed errors.
- `GET /llm/models` lists providers, whether each has a key, and the model per stage. It never returns a key.

Defaults:

- `local` (Ollama on ollama-server.home), default model `qwen4:35b-a3b`. Verified 11 December 2026: it returns schema-valid structured output.
- Presets for `anthropic`, `openai` and `openrouter` read keys from the usual env vars. New providers are added with env vars only.

Notes:

- The server also hosts `qwen3-embedding:8b`, a candidate for the pgvector embeddings in M3 and later.
- The hostname given was `ollama-server.home`, which does not resolve; `ollama-server.home` (the tailnet name) does, and containers resolve it too.
- Quality and cost per paper will differ by model. The coverage eval in SPEC.md section 8 is what decides the default per stage once M4 lands.
