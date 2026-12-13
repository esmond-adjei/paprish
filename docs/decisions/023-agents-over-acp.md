# 023: Agents over the Agent Client Protocol

Date: 13 December 2026. Status: built.

Esmond asked to connect agent harnesses such as Claude Code, OpenCode and Codex, over ACP or A2A.

## Which protocol

ACP, the Agent Client Protocol (agentclientprotocol.com), is what these harnesses speak: OpenCode (`opencode acp`), Gemini CLI (`gemini --acp`), GitHub Copilot CLI (`copilot --acp --stdio`), and Claude Code and Codex through adapters (`claude-agent-acp`, `codex-acp`). The client starts the agent as a program and talks JSON-RPC over its stdin and stdout. A2A, Google's Agent2Agent protocol, connects agents running as web services; none of these harnesses offers it, so it is not built.

## What it does

- **Settings, under Agents**, connects one: pick Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI or another ACP agent, adjust the command if needed, and **Check** it. Checking starts the agent and shakes hands (`initialize`) without opening a session, so no model runs; it names the agent and its version, or says why it would not start.
- **Model that answers questions** is a new choice in Settings, beside the map model. It lists the map model (the default), every model, and every connected agent. The paper chat and the library questions use it.
- **An agent cannot build maps.** Maps need structured output on every call, which ACP does not offer, so agents are left out of the map model list and the API refuses one there.

## How a question reaches an agent

- Paprish starts the agent for each question, in a new empty folder that is deleted afterwards, opens a session and sends one text prompt: the same instructions and paper text the model would get, the conversation so far, and the question. The agent keeps no history between questions.
- Its reasoning (`agent_thought_chunk`) and answer (`agent_message_chunk`) stream into the chat as a model's do. Tool calls show in the reasoning by title. Citations are checked by code as usual.
- **Paprish offers the agent nothing of the user's.** It advertises no file or terminal capabilities, so the agent cannot read or write through Paprish, and it answers every permission request with the agent's reject option, shown in the reasoning as "Paprish declined: ...". The prompt tells the agent everything it needs is in the prompt.
- Stopping an answer sends `session/cancel` and ends the program. An agent that wants a login (`auth_required`, -32000) gets a message to sign in to it once in a terminal; an agent that stops passes on the last of what it wrote to stderr.

## Notes

- Agents are stored with the provider connections in `data/providers.json` (decision 022), as a command split like a shell would, and run without a shell.
- The API runs a command given in Settings. That is the feature, as in any editor that hosts agents, so the API must only listen on this computer. It does: `make dev` keeps uvicorn on its default address, 127.0.0.1.
- Verified 13 December 2026 against the installed OpenCode 2.5.1 and GitHub Copilot CLI 1.0.54: both complete the handshake on protocol version 1. The test suite drives a stand-in agent through the whole protocol, including permission requests, refusals, sign-in errors and cancelling.
