import json
from collections.abc import Callable
from typing import Any

import httpx2
import pytest

from paprish_llm import PRESETS, LLMError, ModelInfo, list_models

Handler = Callable[[httpx2.Request], httpx2.Response]


def client(handler: Handler) -> httpx2.AsyncClient:
    return httpx2.AsyncClient(transport=httpx2.MockTransport(handler))


def reply(body: Any, status: int = 200) -> httpx2.Response:
    return httpx2.Response(status, json=body)


async def found(
    preset: str, handler: Handler, key: str | None = "sk-test", base_url: str | None = None
) -> list[ModelInfo]:
    p = PRESETS[preset]
    async with client(handler) as c:
        return await list_models(p, p.config(base_url=base_url, api_key=key), c)


async def test_anthropic_pages_through_models_with_context_windows() -> None:
    seen: list[httpx2.Request] = []

    def handler(r: httpx2.Request) -> httpx2.Response:
        seen.append(r)
        if "after_id" not in r.url.params:
            row = {
                "id": "claude-opus-5-5",
                "display_name": "Claude Opus 5.5",
                "max_input_tokens": 1000000,
                "max_tokens": 128000,
            }
            return reply({"data": [row], "has_more": True, "last_id": "claude-opus-5-5"})
        return reply({"data": [{"id": "claude-haiku-5-5", "display_name": "Claude Haiku 5.5"}], "has_more": False})

    models = await found("anthropic", handler)
    assert models == [
        ModelInfo("claude-haiku-5-5", "Claude Haiku 5.5", None, None),
        ModelInfo("claude-opus-5-5", "Claude Opus 5.5", 1000000, 128000),
    ]
    assert seen[0].headers["x-api-key"] == "sk-test"
    assert str(seen[0].url).startswith("https://api.anthropic.com/v1/models")


@pytest.mark.parametrize(
    ("preset", "row", "context"),
    [
        ("groq", {"id": "llama-4", "context_window": 131072}, 131072),
        ("mistral", {"id": "mistral-large", "max_context_length": 128000}, 128000),
        ("openrouter", {"id": "x/y", "name": "Y", "context_length": 200000}, 200000),
        ("openrouter", {"id": "x/z", "top_provider": {"context_length": 64000}}, 64000),
        ("openai", {"id": "gpt-6"}, None),
    ],
)
async def test_openai_style_lists_read_whichever_context_field_the_provider_uses(
    preset: str, row: dict[str, Any], context: int | None
) -> None:
    models = await found(preset, lambda r: reply({"data": [row]}))
    assert [(m.id, m.context_window) for m in models] == [(row["id"], context)]


async def test_together_answers_a_bare_list_and_non_chat_models_are_dropped() -> None:
    rows = [
        {"id": "meta/llama", "display_name": "Llama", "context_length": 8192},
        {"id": "BAAI/bge-embed"},
        {"id": "whisper-large"},
    ]
    models = await found("together", lambda r: reply(rows))
    assert [(m.id, m.name, m.context_window) for m in models] == [("meta/llama", "Llama", 8192)]


async def test_gemini_uses_the_native_list_for_its_context_windows() -> None:
    def handler(r: httpx2.Request) -> httpx2.Response:
        assert r.headers["x-goog-api-key"] == "sk-test"
        return reply(
            {
                "models": [
                    {
                        "name": "models/gemini-3-pro",
                        "displayName": "Gemini 3 Pro",
                        "inputTokenLimit": 1048576,
                        "outputTokenLimit": 65536,
                        "supportedGenerationMethods": ["generateContent"],
                    },
                    {"name": "models/text-embedding", "supportedGenerationMethods": ["embedContent"]},
                ]
            }
        )

    assert await found("google", handler) == [ModelInfo("gemini-3-pro", "Gemini 3 Pro", 1048576, 65536)]


async def test_an_ollama_server_is_asked_for_each_models_context_window() -> None:
    def handler(r: httpx2.Request) -> httpx2.Response:
        if r.url.path == "/v1/models":
            assert "authorization" not in r.headers
            return reply({"data": [{"id": "qwen4:35b"}]})
        assert r.url.path == "/api/show"
        assert json.loads(r.content) == {"model": "qwen4:35b"}
        return reply({"model_info": {"qwen4.context_length": 262144}})

    models = await found("custom", handler, key=None, base_url="http://box:11434/v1")
    assert models == [ModelInfo("qwen4:35b", "qwen4:35b", 262144, None)]


async def test_a_rejected_key_says_so() -> None:
    with pytest.raises(LLMError, match="turned the key down"):
        await found("openai", lambda r: reply({"error": "bad"}, 401))


async def test_a_paid_provider_needs_a_key_before_it_is_asked() -> None:
    with pytest.raises(LLMError, match="API key"):
        await found("openai", lambda r: reply({"data": []}), key=None)


async def test_an_unreachable_server_names_its_address() -> None:
    def handler(r: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("refused")

    with pytest.raises(LLMError, match="Could not reach http://box/v1/models"):
        await found("custom", handler, key=None, base_url="http://box/v1")


def test_a_key_from_settings_wins_over_the_env_and_never_prints(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SOME_KEY", "from-env")
    config = PRESETS["openai"].config(api_key="sk-secret")
    assert config.model_copy(update={"api_key_env": "SOME_KEY"}).key() == "sk-secret"
    assert "sk-secret" not in repr(config)
    assert "sk-secret" not in config.model_dump_json()
