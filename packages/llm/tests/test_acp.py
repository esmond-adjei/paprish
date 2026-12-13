import asyncio
import json
import sys
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import cast

import pytest

from paprish_llm import ChatRequest, ChatTurn, LLMError, LLMRefusalError, ProviderConfig, Stage, StageSpec, check_agent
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


async def collect(provider: AcpProvider, request: ChatRequest = ASK) -> list[str | Thought]:
    return [piece async for piece in provider.chat(request, SPEC)]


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


async def test_an_agent_cannot_build_maps(tmp_path: Path) -> None:
    from pydantic import BaseModel

    class Out(BaseModel):
        x: int

    from paprish_llm import StructuredRequest

    with pytest.raises(LLMError, match="a model builds maps"):
        await agent("ok", tmp_path / "j").structured(StructuredRequest(instructions="", output=Out), SPEC)
