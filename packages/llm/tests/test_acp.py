import asyncio
import json
import os
import sys
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import cast

import pytest
from pydantic import BaseModel

from paprish_llm import (
    AgentModel,
    ChatRequest,
    ChatTurn,
    LLMError,
    LLMRefusalError,
    ProviderConfig,
    Stage,
    StageSpec,
    StructuredRequest,
    agent_models,
    check_agent,
)
from paprish_llm.providers import acp
from paprish_llm.providers.acp import AcpError, AcpProvider, render
from paprish_llm.types import ModelRef, Thought

FAKE = str(Path(__file__).with_name("fake_acp_agent.py"))
SPEC = StageSpec(stage=Stage.CHAT, ref=ModelRef("fake", "agent"), effort="low", max_tokens=8000)
ASK = ChatRequest(
    system="Cite sentences.",
    document="[s0007] It sorts in linear time.",
    turns=[ChatTurn("user", "What is it?"), ChatTurn("assistant", "A sorter."), ChatTurn("user", "How fast?")],
)


def agent(mode: str, journal: Path) -> AcpProvider:
    command = [sys.executable, FAKE, mode, str(journal)]
    return AcpProvider("fake", ProviderConfig(kind="acp", command=command, label="Fake Agent"))


async def collect(provider: AcpProvider, request: ChatRequest = ASK, model: str = "agent") -> list[str | Thought]:
    spec = StageSpec(stage=Stage.CHAT, ref=ModelRef("fake", model), effort="low", max_tokens=8000)
    return [piece async for piece in provider.chat(request, spec)]


async def test_an_agent_answers_in_one_prompt_and_every_tool_permission_is_declined(tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    pieces = await collect(agent("ok", journal))
    assert "".join(p for p in pieces if isinstance(p, str)) == "Sorted fast [s0007]."
    thoughts = "".join(p.text for p in pieces if isinstance(p, Thought))
    assert "Reading." in thoughts
    assert "Read paper.md" in thoughts
    assert "Paprish declined: Read paper.md" in thoughts
    lines = journal.read_text().splitlines()
    prompt = json.loads(lines[0].removeprefix("prompt:"))
    assert prompt == render(ASK)
    assert json.loads(lines[1].removeprefix("permission:")) == {"outcome": {"outcome": "selected", "optionId": "no"}}


def test_the_prompt_carries_the_document_the_conversation_and_the_question() -> None:
    text = render(ASK)
    assert text.startswith("Cite sentences.")
    assert "<document>\n[s0007] It sorts in linear time.\n</document>" in text
    assert "Reader: What is it?\n\nYou: A sorter." in text
    assert text.endswith("Answer this:\n\nHow fast?")


@pytest.mark.parametrize("mode", ["auth", "late-auth"])
async def test_an_agent_that_wants_a_login_says_so(mode: str, tmp_path: Path) -> None:
    with pytest.raises(LLMError, match="needs you to sign in"):
        await collect(agent(mode, tmp_path / "j"))


async def test_a_refusal_is_reported_as_one(tmp_path: Path) -> None:
    with pytest.raises(LLMRefusalError):
        await collect(agent("refuse", tmp_path / "j"))


async def test_stopping_early_cancels_the_turn(tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    stream = cast(AsyncGenerator[str | Thought], agent("hang", journal).chat(ASK, SPEC))

    async def first() -> None:
        async for _ in stream:
            pass

    task = asyncio.create_task(first())
    for _ in range(100):
        if journal.exists() and "prompt:" in journal.read_text():
            break
        await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    await stream.aclose()
    assert journal.read_text().splitlines()[-1] == "cancelled"


def running(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


@pytest.mark.parametrize("cancels", [1, 2])
@pytest.mark.parametrize(("mode", "ready"), [("clingy", "prompt:"), ("deaf", "asleep")])
async def test_stopping_ends_the_agent_and_what_it_started(
    mode: str, ready: str, cancels: int, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(acp, "CANCEL_SECONDS", 0.3)
    monkeypatch.setattr(acp, "EXIT_SECONDS", 0.5)
    journal = tmp_path / "journal"
    # Longer than a pipe holds, so an agent that has stopped reading leaves the prompt half sent.
    long = ChatRequest(turns=[ChatTurn("user", "a" * 1_000_000)])
    task = asyncio.create_task(collect(agent(mode, journal), long))
    for _ in range(100):
        if journal.exists() and ready in journal.read_text():
            break
        await asyncio.sleep(0.05)
    for _ in range(cancels):
        await asyncio.sleep(0.1)
        task.cancel()
    done, _ = await asyncio.wait({task}, timeout=5)
    pids = [int(p) for p in journal.read_text().splitlines()[0].removeprefix("pids:").split()]
    for _ in range(40):
        if not any(map(running, pids)):
            break
        await asyncio.sleep(0.05)
    assert done
    assert [p for p in pids if running(p)] == []


async def test_checking_an_agent_shakes_hands_without_a_session(tmp_path: Path) -> None:
    info = await check_agent([sys.executable, FAKE, "ok", str(tmp_path / "j")], "Fake")
    assert (info.name, info.version, info.protocol) == ("Fake Agent", "1.2.3", 1)
    assert not (tmp_path / "j").exists() or "prompt" not in (tmp_path / "j").read_text()


async def test_an_agent_that_stops_passes_on_what_it_said(tmp_path: Path) -> None:
    with pytest.raises(AcpError, match="missing login token"):
        await check_agent([sys.executable, FAKE, "crash", str(tmp_path / "j")], "Fake")


async def test_a_missing_program_says_it_is_not_installed() -> None:
    with pytest.raises(LLMError, match="Could not start no-such-agent-xyz"):
        await check_agent(["no-such-agent-xyz"], "Nothing")


class Out(BaseModel):
    x: int


WANTED = StructuredRequest(instructions="Count it.", output=Out, document="[s0001] Seven.", system="Be exact.")


async def test_an_agent_is_shown_the_schema_and_told_what_was_wrong_with_its_reply(tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    result = await agent("json", journal).structured(WANTED, SPEC)
    assert (result.output, result.served_by) == (Out(x=7), "fake:small")
    first, second = (json.loads(line.removeprefix("prompt:")) for line in journal.read_text().splitlines())
    assert "[s0001] Seven." in first
    assert json.dumps(Out.model_json_schema()) in first
    assert "- x: Input should be a valid integer" in second


async def test_an_agent_that_never_fits_the_schema_gives_up(tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    with pytest.raises(LLMError, match="after 3 tries"):
        await agent("stubborn", journal).structured(WANTED, SPEC)
    assert len(journal.read_text().splitlines()) == 3


@pytest.mark.parametrize("mode", ["ok", "old-models"])
async def test_an_agent_lists_its_models_without_running_one(mode: str, tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    found = await agent_models([sys.executable, FAKE, mode, str(journal)], "Fake Agent")
    assert found.current == "small"
    assert found.options == [AgentModel("small", "Small"), AgentModel("large", "Large")]
    assert not journal.exists() or "prompt:" not in journal.read_text()


@pytest.mark.parametrize(("mode", "method"), [("ok", "session/set_config_option"), ("old-models", "session/set_model")])
async def test_a_chosen_model_is_set_before_the_question(mode: str, method: str, tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    await collect(agent(mode, journal), model="large")
    lines = journal.read_text().splitlines()
    assert lines[0] == f"{method}:large"
    assert lines[1].startswith("prompt:")


async def test_the_agent_default_or_its_current_model_sets_nothing(tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    await collect(agent("ok", journal), model="small")
    assert journal.read_text().splitlines()[0].startswith("prompt:")


async def test_a_model_the_agent_no_longer_offers_is_named(tmp_path: Path) -> None:
    with pytest.raises(LLMError, match="no longer offers huge"):
        await collect(agent("ok", tmp_path / "j"), model="huge")


PICTURE = "data:image/png;base64,iVBORw0KGgo="
SEEN = ChatRequest(turns=[ChatTurn("user", "What does this show?", (PICTURE,))])


async def test_a_picture_goes_to_an_agent_that_can_see_it(tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    await collect(agent("eyes", journal), SEEN)
    assert json.loads(journal.read_text().splitlines()[1].removeprefix("images:")) == ["image/png"]


async def test_an_agent_that_cannot_see_says_so_before_it_is_asked(tmp_path: Path) -> None:
    journal = tmp_path / "journal"
    with pytest.raises(LLMError, match="can't look at pictures"):
        await collect(agent("ok", journal), SEEN)
    assert not journal.exists() or "prompt:" not in journal.read_text()
