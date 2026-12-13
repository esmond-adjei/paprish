import { expect, test } from "vitest";
import { answerLogo, providerOf, shortModel, withoutMaker } from "./ProviderLogo";

test("a model name gives its provider, whether it comes from a key, a server or an agent", () => {
  expect(providerOf("openai:gpt-6")).toBe("openai");
  expect(providerOf("openai-2:gpt-6")).toBe("openai");
  expect(providerOf("local:qwen4:35b-a3b")).toBe("local");
  expect(providerOf("ollama/qwen3vl:latest")).toBe("ollama");
  expect(providerOf("Anthropic")).toBe("anthropic");
});

test("a name drops the maker its logo already shows", () => {
  expect(withoutMaker("Anthropic / Claude Opus 4.8")).toBe("Claude Opus 4.8");
  expect(withoutMaker("qwen4:35b-a3b")).toBe("qwen4:35b-a3b");
  expect(shortModel("local:qwen4:35b-a3b")).toBe("qwen4:35b-a3b");
  expect(shortModel("opencode:ollama/qwen3vl:latest")).toBe("qwen3vl:latest");
  expect(shortModel("opencode:agent")).toBe("opencode");
  expect(answerLogo("opencode:ollama/qwen3vl:latest")).toBe("ollama/qwen3vl:latest");
  expect(answerLogo("openai:gpt-6")).toBe("openai:gpt-6");
});
