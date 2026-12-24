"""Agent harnesses such as Claude Code, Codex and OpenCode, reached over the Agent Client Protocol on stdio."""

import asyncio
import contextlib
import itertools
import json
import os
import shutil
import signal
import tempfile
from collections import deque
from collections.abc import AsyncGenerator, AsyncIterator
from dataclasses import dataclass
from typing import Any

import structlog
from pydantic import BaseModel, ValidationError

from paprish_llm.config import ProviderConfig
from paprish_llm.types import (
    ChatRequest,
    ChatTurn,
    LLMError,
    LLMRefusalError,
    LLMResult,
    LLMTruncatedError,
    StageSpec,
    StructuredRequest,
    Thought,
    image_parts,
)

log = structlog.get_logger()

PROTOCOL = 1
AUTH_REQUIRED = -32000
# One JSON-RPC message per line, and an agent may send a long answer in one.
LINE_LIMIT = 64 * 1024 * 1024
START_SECONDS = 60
QUIET_SECONDS = 600
CANCEL_SECONDS = 1
EXIT_SECONDS = 3
CLIENT = {"name": "paprish", "title": "Paprish", "version": "0.1.0"}
DONE = object()
OWN_MODEL = "agent"
JSON_TRIES = 3
MAX_FAULTS = 12


class AcpError(LLMError):
    def __init__(self, message: str, code: int | None = None) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class AgentInfo:
    name: str
    version: str | None
    protocol: int


@dataclass(frozen=True)
class AgentModel:
    value: str
    name: str


@dataclass(frozen=True)
class AgentModels:
    current: str | None
    options: list[AgentModel]
    config_id: str | None = None


def _flatten(options: list[dict[str, Any]]) -> list[AgentModel]:
    out: list[AgentModel] = []
    for o in options:
        if "options" in o:
            out += _flatten(o["options"])
        elif "value" in o:
            out.append(AgentModel(value=str(o["value"]), name=str(o.get("name") or o["value"])))
    return out


def session_models(session: dict[str, Any]) -> AgentModels:
    """The models a new session offers: a config option of category model, or the older models field."""
    for option in session.get("configOptions") or []:
        if option.get("category") == "model" or option.get("id") == "model":
            return AgentModels(
                current=option.get("currentValue"),
                options=_flatten(option.get("options") or []),
                config_id=str(option["id"]),
            )
    if models := session.get("models"):
        return AgentModels(
            current=models.get("currentModelId"),
            options=[
                AgentModel(value=str(m["modelId"]), name=str(m.get("name") or m["modelId"]))
                for m in models.get("availableModels") or []
            ],
        )
    return AgentModels(current=None, options=[])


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
        else:
            return await future
        finally:
            self.pending.pop(rid, None)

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

    def _kill(self) -> None:
        with contextlib.suppress(ProcessLookupError, PermissionError):
            if os.name == "posix":
                # The agent leads its own group, so what it started goes too, even once it has exited itself.
                os.killpg(self.proc.pid, signal.SIGKILL)
            else:
                self.proc.kill()

    async def close(self) -> None:
        if self.proc.stdin and not self.proc.stdin.is_closing():
            self.proc.stdin.close()
        try:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self.proc.wait(), EXIT_SECONDS)
        finally:
            # No await before this: a second cancel must not leave the agent running.
            self._kill()
            for task in self.tasks:
                task.cancel()
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(self.proc.wait(), EXIT_SECONDS)
        await asyncio.gather(*self.tasks, return_exceptions=True)


async def _open(argv: list[str], label: str, cwd: str) -> tuple[_Connection, dict[str, Any]]:
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            cwd=cwd,
            limit=LINE_LIMIT,
            start_new_session=True,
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


def _signin(label: str, e: AcpError) -> LLMError:
    if e.code == AUTH_REQUIRED or str(e).lower().startswith("authentication required"):
        return LLMError(f"{label} needs you to sign in. Run it once in a terminal, log in, then ask again.")
    return e


async def _new_session(conn: _Connection, label: str, cwd: str) -> dict[str, Any]:
    try:
        session = await asyncio.wait_for(conn.request("session/new", {"cwd": cwd, "mcpServers": []}), START_SECONDS)
    except AcpError as e:
        raise _signin(label, e) from e
    except TimeoutError as e:
        raise LLMError(f"{label} did not open a session within {START_SECONDS} seconds") from e
    if not isinstance(session, dict) or "sessionId" not in session:
        raise LLMError(f"{label} opened no session")
    return session


async def agent_models(argv: list[str], label: str) -> AgentModels:
    """Opens a session to read the agent's model list and closes it unused, so no model runs."""
    cwd = tempfile.mkdtemp(prefix="paprish-agent-")
    conn: _Connection | None = None
    try:
        conn, _ = await _open(argv, label, cwd)
        return session_models(await _new_session(conn, label, cwd))
    finally:
        if conn:
            await conn.close()
        shutil.rmtree(cwd, ignore_errors=True)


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


def ask_for_json(request: StructuredRequest[Any]) -> ChatRequest:
    """ACP has no structured output, so the schema travels in the prompt and the reply is checked here."""
    schema = json.dumps(request.output.model_json_schema())
    wanted = (
        f"{request.instructions}\n\nReply with one JSON object that matches this JSON schema, and nothing else: "
        f"no explanation and no code fence.\n\n{schema}"
    )
    return ChatRequest(turns=[ChatTurn("user", wanted)], document=request.document, system=request.system)


def _faults(e: ValidationError) -> str:
    found = e.errors(include_url=False, include_input=False, include_context=False)
    return "\n".join(f"- {'.'.join(map(str, f['loc'])) or 'reply'}: {f['msg']}" for f in found[:MAX_FAULTS])


@dataclass
class _Session:
    conn: _Connection
    sid: str
    model: str | None
    """The agent's name for the model answering, when it says."""
    running: bool = False


class AcpProvider:
    """Answers questions and builds maps through a coding agent's own model and account."""

    def __init__(self, name: str, config: ProviderConfig) -> None:
        if not config.command:
            raise ValueError(f"agent {name!r} has no command")
        self.name = name
        self.argv = list(config.command)
        self.label = config.label or name

    async def _use_model(self, conn: _Connection, sid: str, session: dict[str, Any], model: str) -> None:
        offered = session_models(session)
        if not offered.options:
            raise LLMError(f"{self.label} does not let Paprish choose its model; choose its own default")
        if model not in {m.value for m in offered.options}:
            raise LLMError(f"{self.label} no longer offers {model}; choose another model")
        if model == offered.current:
            return
        if offered.config_id:
            params = {"sessionId": sid, "configId": offered.config_id, "value": model}
            await conn.request("session/set_config_option", params)
        else:
            await conn.request("session/set_model", {"sessionId": sid, "modelId": model})

    @contextlib.asynccontextmanager
    async def _session(self, model: str, pictures: bool = False) -> AsyncIterator[_Session]:
        """One agent process in an empty folder, with the model chosen; a turn left unfinished is cancelled."""
        cwd = tempfile.mkdtemp(prefix="paprish-agent-")
        conn: _Connection | None = None
        session: _Session | None = None
        try:
            conn, init = await _open(self.argv, self.label, cwd)
            if pictures and not init.get("agentCapabilities", {}).get("promptCapabilities", {}).get("image"):
                raise LLMError(f"{self.label} can't look at pictures. Choose a model that can in Settings.")
            opened = await _new_session(conn, self.label, cwd)
            sid = str(opened["sessionId"])
            if model == OWN_MODEL:
                session = _Session(conn, sid, session_models(opened).current)
            else:
                await self._use_model(conn, sid, opened, model)
                session = _Session(conn, sid, model)
            yield session
        finally:
            try:
                if conn and session and session.running:
                    # An agent that has stopped reading would hold this up for good.
                    with contextlib.suppress(TimeoutError):
                        notice = conn.notify("session/cancel", {"sessionId": session.sid})
                        await asyncio.wait_for(notice, CANCEL_SECONDS)
            finally:
                try:
                    if conn:
                        await conn.close()
                finally:
                    shutil.rmtree(cwd, ignore_errors=True)

    async def _turn(self, session: _Session, prompt: list[dict[str, Any]]) -> AsyncGenerator[str | Thought]:
        conn = session.conn
        session.running = True
        turn = asyncio.create_task(conn.request("session/prompt", {"sessionId": session.sid, "prompt": prompt}))
        try:
            while not (turn.done() and conn.updates.empty()):
                getter = asyncio.ensure_future(conn.updates.get())
                try:
                    done, _ = await asyncio.wait(
                        {getter, turn}, timeout=QUIET_SECONDS, return_when=asyncio.FIRST_COMPLETED
                    )
                finally:
                    getter.cancel()
                if getter not in done:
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
                raise _signin(self.label, e) from e
        finally:
            turn.cancel()
            await asyncio.gather(turn, return_exceptions=True)
        session.running = False
        stop = (result or {}).get("stopReason")
        if stop == "refusal":
            raise LLMRefusalError(self.label)
        if stop in ("max_tokens", "max_turn_requests"):
            raise LLMTruncatedError(f"{self.label} stopped early ({stop})")

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        text = render(ask_for_json(request))
        async with self._session(spec.ref.model) as session:
            for attempt in range(1, JSON_TRIES + 1):
                pieces = self._turn(session, [{"type": "text", "text": text}])
                reply = "".join([p async for p in pieces if isinstance(p, str)])
                try:
                    output = request.output.model_validate_json(reply[reply.find("{") : reply.rfind("}") + 1])
                except ValidationError as e:
                    faults = _faults(e)
                    log.warning("agent reply did not fit", agent=self.name, attempt=attempt, faults=faults)
                    text = (
                        f"That reply could not be used:\n{faults}\n\n"
                        "Send the whole JSON object again with this fixed, and nothing else."
                    )
                    continue
                return LLMResult(output=output, served_by=f"{self.name}:{session.model or OWN_MODEL}")
        raise LLMError(f"{self.label} didn't answer in the form Paprish needs, after {JSON_TRIES} tries")

    async def chat(self, request: ChatRequest, spec: StageSpec) -> AsyncIterator[str | Thought]:
        pictures = request.turns[-1].images if request.turns else ()
        prompt: list[dict[str, Any]] = [{"type": "text", "text": render(request)}]
        for url in pictures:
            media, data = image_parts(url)
            prompt.append({"type": "image", "mimeType": media, "data": data})
        async with (
            self._session(spec.ref.model, bool(pictures)) as session,
            contextlib.aclosing(self._turn(session, prompt)) as pieces,
        ):
            async for piece in pieces:
                yield piece
