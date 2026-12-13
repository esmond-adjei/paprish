# 022: Your own providers

Date: 13 December 2026. Status: built.

Esmond asked to connect their own models: pick a provider, add an API key, see its models with their context windows, and choose which ones appear in the model selector.

## What it does

- **Settings, under Your own providers**, has a Connect a provider button. The form offers Anthropic, OpenAI, OpenRouter, Google Gemini, Groq, Mistral, DeepSeek, Together AI, xAI, and any other OpenAI-compatible server (Ollama, LM Studio, vLLM), which takes a name and an address.
- **Find models** asks the provider which models it offers, using the key in the form. The list shows each model's name, id and context window where the provider says it. Listing models is free at every provider.
- **The models ticked join the model list** in Settings, as `connection:model`, with their provider and context window beside them. Picking one makes it the model for maps, chat and the library questions, as before.
- **A connection can be changed or removed.** Changing it keeps the stored key unless a new one is typed; removing it deletes the key.

## Decisions

- **The provider list lives in `packages/llm/catalog.py`**, beside the adapters, so one place says how each provider is reached and listed. Most providers speak the OpenAI API, so they share the `openai_compatible` adapter; Anthropic keeps its native adapter (decision 004).
- **Context windows come from wherever each provider keeps them.** Anthropic returns `max_input_tokens`; Groq `context_window`; Mistral `max_context_length`; OpenRouter and Together `context_length`. Gemini's OpenAI-style list has none, so Paprish reads Google's native list instead. An Ollama server keeps them behind `/api/show`, which Paprish asks per model. OpenAI, DeepSeek and xAI do not publish them, so none is shown.
- **Models that cannot chat are left out** of OpenAI-style lists by name (embeddings, speech, images, moderation).
- **Keys are stored in `data/providers.json`, created readable and writable only by the user's account (mode 600).** The data folder is git-ignored. Keys never go back to the browser: the API returns only the last four characters, and the config holds them as a `SecretStr`, so they print as stars in logs. Env keys (decision 004) still work and lose to a key entered in Settings for the same provider name. A database row would have been simpler but would put keys into every database dump.
- **A connection's id is the provider part of a model name.** Presets use their own id (`anthropic`), so connecting Anthropic in Settings replaces the env preset of that name. A server of one's own gets an id made from its name (`lab-box`), and `local` stays reserved for the default server.

## Limits

- Building a map needs structured output. Many hosted models take a JSON schema through the OpenAI API, but some providers accept only plain JSON or none, so a map build can fail with a model that chats well. A separate model for chat is the next step.
- Paprish never calls a paid model while connecting. The first real cost comes when a connected model builds a map or answers a question.
