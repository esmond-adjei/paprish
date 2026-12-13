"""Agent harnesses such as Claude Code, Codex and OpenCode, reached over the Agent Client Protocol on stdio."""

import asyncio
import contextlib
import itertools
import json
import shutil
import tempfile
from collections import deque
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

import structlog
from pydantic import BaseModel

from paprish_llm.config import ProviderConfig
from paprish_llm.types import (
    ChatRequest,
    LLMError,
    LLMRefusalError,
    LLMResult,
    LLMTruncatedError,
    StageSpec,
    StructuredRequest,
    Thought,
)

log = structlog.get_logger()

PROTOCOL = 1
AUTH_REQUIRED = -32000
# One JSON-RPC message per line, and an agent may send a long answer in one.
LINE_LIMIT = 64 * 1024 * 1024
START_SECONDS = 60
QUIET_SECONDS = 600
CLIENT = {"name": "paprish", "title": "Paprish", "version": "0.1.0"}
DONE = object()


class AcpError(LLMError):
    def __init__(self, message: str, code: int | None = None) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class AgentInfo:
    name: str
    version: str | None
    protocol: int


class _Connection:
    """One agent process: requests out, responses and updates in, and every permission request declined."""

    def __init__(self, proc: asyncio.subprocess.Process, label: str) -> None:
        self.proc = proc
        self.label = label
        self.ids = itertools.count(1)
        self.pending: dict[int, asyncio.Future[Any]] = {}
        self.updates: asyncio.Queue[Any] = asyncio.Queue()
        self.stderr: deque[str] = deque(maxlen=20)
        self.tasks = [asyncio.create_task(self._read()), asyncio.create_task(self._drain())]

    async def _send(self, message: dict[str, Any]) -> None:
        assert self.proc.stdin
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", **message}).encode() + b"\n")
        await self.proc.stdin.drain()

    async def request(self, method: str, params: dict[str, Any]) -> Any:
        rid = next(self.ids)
        future: asyncio.Future[Any] = asyncio.get_running_loop().create_future()
        self.pending[rid] = future
        try:
            await self._send({"id": rid, "method": method, "params": params})
        except (BrokenPipeError, ConnectionResetError) as e:
            raise AcpError(self._stopped()) from e
        return await future

    async def notify(self, method: str, params: dict[str, Any]) -> None:
        with contextlib.suppress(BrokenPipeError, ConnectionResetError, AssertionError):
            await self._send({"method": method, "params": params})

    def _stopped(self) -> str:
        tail = " ".join(self.stderr).strip()
        return f"{self.label} stopped" + (f": {tail[-300:]}" if tail else "")

    async def _drain(self) -> None:
        assert self.proc.stderr
        async for line in self.proc.stderr:
            self.stderr.append(line.decode(errors="replace").strip())

    async def _read(self) -> None:
        assert self.proc.stdout
        try:
            async for line in self.proc.stdout:
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue
                if "method" not in msg:
                    future = self.pending.pop(msg.get("id"), None)
                    if future and not future.done():
                        if err := msg.get("error"):
                            future.set_exception(AcpError(str(err.get("message", err)), err.get("code")))
                        else:
                            future.set_result(msg.get("result"))
                elif "id" in msg:
                    await self._answer(msg)
                elif msg["method"] == "session/update":
                    await self.updates.put(msg.get("params", {}).get("update", {}))
        finally:
            for future in self.pending.values():
                if not future.done():
                    future.set_exception(AcpError(self._stopped()))
            await self.updates.put(DONE)

    async def _answer(self, msg: dict[str, Any]) -> None:
        if msg["method"] != "session/request_permission":
            await self._send({"id": msg["id"], "error": {"code": -32601, "message": "Paprish does not offer this"}})
            return
        params = msg.get("params", {})
        options = params.get("options", [])
        refuse = next((o for kind in ("reject_once", "reject_always") for o in options if o.get("kind") == kind), None)
        outcome = {"outcome": "selected", "optionId": refuse["optionId"]} if refuse else {"outcome": "cancelled"}
        await self._send({"id": msg["id"], "result": {"outcome": outcome}})
        title = (params.get("toolCall") or {}).get("title") or "a tool"
        await self.updates.put({"sessionUpdate": "paprish_declined", "title": title})

    async def close(self) -> None:
        if self.proc.stdin and not self.proc.stdin.is_closing():
            self.proc.stdin.close()
        try:
            await asyncio.wait_for(self.proc.wait(), 3)
        except TimeoutError:
            with contextlib.suppress(ProcessLookupError):
                self.proc.kill()
            await self.proc.wait()
        for task in self.tasks:
            task.cancel()


async def _open(argv: list[str], label: str, cwd: str) -> tuple[_Connection, dict[str, Any]]:
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            cwd=cwd,
            limit=LINE_LIMIT,
        )
    except (FileNotFoundError, PermissionError) as e:
        raise LLMError(f"Could not start {argv[0]}: it is not installed, or not on the PATH Paprish runs with") from e
    conn = _Connection(proc, label)
    try:
        # No fs or terminal capabilities: the agent reads nothing of the user's through Paprish.
        params = {"protocolVersion": PROTOCOL, "clientCapabilities": {}, "clientInfo": CLIENT}
        init = await asyncio.wait_for(conn.request("initialize", params), START_SECONDS)
    except TimeoutError as e:
        await conn.close()
        raise LLMError(f"{label} did not answer within {START_SECONDS} seconds") from e
    except BaseException:
        await conn.close()
        raise
    if not isinstance(init, dict) or init.get("protocolVersion") != PROTOCOL:
        await conn.close()
        raise LLMError(f"{label} speaks a protocol version Paprish does not")
    return conn, init


async def check_agent(argv: list[str], label: str) -> AgentInfo:
    """Starts the agent and shakes hands, without a session, so it costs nothing."""
    cwd = tempfile.mkdtemp(prefix="paprish-agent-")
    try:
        conn, init = await _open(argv, label, cwd)
        await conn.close()
    finally:
        shutil.rmtree(cwd, ignore_errors=True)
    info = init.get("agentInfo") or {}
    return AgentInfo(
        name=info.get("title") or info.get("name") or label, version=info.get("version"), protocol=PROTOCOL
    )


def render(request: ChatRequest) -> str:
    """One prompt: the agent keeps no history between Paprish's calls."""
    parts = [request.system or ""]
    if request.document:
        parts.append(f"<document>\n{request.document}\n</document>")
    *earlier, last = request.turns
    if earlier:
        said = "\n\n".join(f"{'Reader' if t.role == 'user' else 'You'}: {t.content}" for t in earlier)
        parts.append(f"<conversation>\n{said}\n</conversation>")
    parts.append(
        f"Everything you need is above. Do not use tools, read files or run commands. Answer this:\n\n{last.content}"
    )
    return "\n\n".join(p for p in parts if p)


def _text(update: dict[str, Any]) -> str:
    content = update.get("content") or {}
    return str(content.get("text", "")) if content.get("type") == "text" else ""


class AcpProvider:
    """Answers questions through a coding agent's own model and account; it cannot build maps."""

    def __init__(self, name: str, config: ProviderConfig) -> None:
        if not config.command:
            raise ValueError(f"agent {name!r} has no command")
        self.name = name
        self.argv = list(config.command)
        self.label = config.label or name

    def _signin(self, e: AcpError) -> LLMError:
        if e.code == AUTH_REQUIRED or str(e).lower().startswith("authentication required"):
            return LLMError(f"{self.label} needs you to sign in. Run it once in a terminal, log in, then ask again.")
        return e

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        raise LLMError(f"{self.label} is an agent: it answers questions, but a model builds maps")

    async def chat(self, request: ChatRequest, spec: StageSpec) -> AsyncIterator[str | Thought]:
        cwd = tempfile.mkdtemp(prefix="paprish-agent-")
        conn: _Connection | None = None
        sid: str | None = None
        finished = False
        try:
            conn, _ = await _open(self.argv, self.label, cwd)
            try:
                session = await asyncio.wait_for(
                    conn.request("session/new", {"cwd": cwd, "mcpServers": []}), START_SECONDS
                )
            except AcpError as e:
                raise self._signin(e) from e
            sid = str(session["sessionId"])
            prompt = [{"type": "text", "text": render(request)}]
            turn = asyncio.create_task(conn.request("session/prompt", {"sessionId": sid, "prompt": prompt}))
            while not (turn.done() and conn.updates.empty()):
                getter = asyncio.ensure_future(conn.updates.get())
                done, _ = await asyncio.wait({getter, turn}, timeout=QUIET_SECONDS, return_when=asyncio.FIRST_COMPLETED)
                if not getter.done():
                    getter.cancel()
                    if not done:
                        raise LLMError(f"{self.label} went quiet for {QUIET_SECONDS // 60} minutes")
                    continue
                update = getter.result()
                if update is DONE:
                    break
                kind = update.get("sessionUpdate")
                if kind == "agent_message_chunk" and (text := _text(update)):
                    yield text
                elif kind == "agent_thought_chunk" and (text := _text(update)):
                    yield Thought(text)
                elif kind == "tool_call":
                    yield Thought(f"\n{update.get('title') or 'Using a tool'}\n")
                elif kind == "paprish_declined":
                    yield Thought(f"\nPaprish declined: {update['title']}\n")
            try:
                result = await turn
            except AcpError as e:
                # Some agents open a session and only ask for a login when their model is first called.
                raise self._signin(e) from e
            finished = True
            stop = (result or {}).get("stopReason")
            if stop == "refusal":
                raise LLMRefusalError(self.label)
            if stop in ("max_tokens", "max_turn_requests"):
                raise LLMTruncatedError(f"{self.label} stopped early ({stop})")
        finally:
            if conn:
                if sid and not finished:
                    await conn.notify("session/cancel", {"sessionId": sid})
                await conn.close()
            shutil.rmtree(cwd, ignore_errors=True)
