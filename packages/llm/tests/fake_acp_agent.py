"""A stand-in ACP agent for tests: argument one picks ok, auth, late-auth, refuse, crash or hang; two is a log file."""

import json
import sys

mode = sys.argv[1]
journal = open(sys.argv[2], "a")  # noqa: SIM115


def note(text: str) -> None:
    journal.write(text + "\n")
    journal.flush()


waiting: dict[int, str] = {}


def send(message: dict[str, object]) -> None:
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
    sys.stdout.flush()


def update(sid: str, **body: object) -> None:
    send({"method": "session/update", "params": {"sessionId": sid, "update": body}})


for line in sys.stdin:
    msg = json.loads(line)
    method = msg.get("method")
    if method is None:
        # The client's answer to our permission request.
        note("permission:" + json.dumps(msg.get("result")))
        prompt_id = waiting.pop(msg["id"])
        update("s1", sessionUpdate="agent_message_chunk", content={"type": "text", "text": "Sorted "})
        update("s1", sessionUpdate="agent_message_chunk", content={"type": "text", "text": "fast [s0007]."})
        send({"id": prompt_id, "result": {"stopReason": "end_turn"}})
    elif method == "initialize":
        assert msg["params"]["protocolVersion"] == 1
        if mode == "crash":
            print("missing login token", file=sys.stderr, flush=True)
            sys.exit(3)
        send(
            {
                "id": msg["id"],
                "result": {
                    "protocolVersion": 1,
                    "agentCapabilities": {},
                    "agentInfo": {"name": "fake-agent", "title": "Fake Agent", "version": "1.2.3"},
                    "authMethods": [],
                },
            }
        )
    elif method == "session/new":
        if mode == "auth":
            send({"id": msg["id"], "error": {"code": -32000, "message": "Authentication required"}})
        else:
            send({"id": msg["id"], "result": {"sessionId": "s1"}})
    elif method == "session/prompt":
        text = msg["params"]["prompt"][0]["text"]
        note("prompt:" + json.dumps(text))
        if mode == "hang":
            continue
        if mode == "late-auth":
            send({"id": msg["id"], "error": {"code": -32000, "message": "Authentication required: provider"}})
            continue
        update("s1", sessionUpdate="agent_thought_chunk", content={"type": "text", "text": "Reading."})
        if mode == "refuse":
            send({"id": msg["id"], "result": {"stopReason": "refusal"}})
            continue
        update("s1", sessionUpdate="tool_call", toolCallId="t1", title="Read paper.md", kind="read", status="pending")
        waiting[900] = msg["id"]
        send(
            {
                "id": 900,
                "method": "session/request_permission",
                "params": {
                    "sessionId": "s1",
                    "toolCall": {"toolCallId": "t1", "title": "Read paper.md"},
                    "options": [
                        {"optionId": "yes", "name": "Allow", "kind": "allow_once"},
                        {"optionId": "no", "name": "Reject", "kind": "reject_once"},
                    ],
                },
            }
        )
    elif method == "session/cancel":
        note("cancelled")
        sys.exit(0)
