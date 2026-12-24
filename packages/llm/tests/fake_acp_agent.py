"""A stand-in ACP agent for tests: argument one picks its behaviour, as the modes below; two is a log file."""

import json
import os
import subprocess
import sys
import time

mode = sys.argv[1]
journal = open(sys.argv[2], "a")  # noqa: SIM115


def note(text: str) -> None:
    journal.write(text + "\n")
    journal.flush()


if mode in ("clingy", "deaf"):
    child = subprocess.Popen(["sleep", "20"])
    note(f"pids:{os.getpid()} {child.pid}")

waiting: dict[int, str] = {}
asked = 0
MODELS = [{"value": "small", "name": "Small"}, {"value": "large", "name": "Large"}]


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
                    "agentCapabilities": {"promptCapabilities": {"image": True}} if mode == "eyes" else {},
                    "agentInfo": {"name": "fake-agent", "title": "Fake Agent", "version": "1.2.3"},
                    "authMethods": [],
                },
            }
        )
    elif method == "session/new":
        if mode == "deaf":
            send({"id": msg["id"], "result": {"sessionId": "s1"}})
            note("asleep")
            time.sleep(20)
        elif mode == "auth":
            send({"id": msg["id"], "error": {"code": -32000, "message": "Authentication required"}})
        elif mode == "old-models":
            models = [{"modelId": m["value"], "name": m["name"]} for m in MODELS]
            send(
                {
                    "id": msg["id"],
                    "result": {"sessionId": "s1", "models": {"currentModelId": "small", "availableModels": models}},
                }
            )
        else:
            option = {"id": "model", "name": "Model", "category": "model", "type": "select", "currentValue": "small"}
            grouped = [{"group": "g", "name": "Group", "options": MODELS}]
            send({"id": msg["id"], "result": {"sessionId": "s1", "configOptions": [{**option, "options": grouped}]}})
    elif method in ("session/set_config_option", "session/set_model"):
        params = msg["params"]
        note(f"{method}:" + (params.get("value") or params.get("modelId")))
        send({"id": msg["id"], "result": {}})
    elif method == "session/prompt":
        text = msg["params"]["prompt"][0]["text"]
        note("prompt:" + json.dumps(text))
        if mode == "eyes":
            note("images:" + json.dumps([b["mimeType"] for b in msg["params"]["prompt"][1:]]))
        if mode in ("hang", "clingy"):
            continue
        if mode in ("json", "stubborn"):
            asked += 1
            good = mode == "json" and asked > 1
            reply = 'Here it is:\n```json\n{"x": 7}\n```' if good else '{"x": "many"}'
            update("s1", sessionUpdate="agent_message_chunk", content={"type": "text", "text": reply})
            send({"id": msg["id"], "result": {"stopReason": "end_turn"}})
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
