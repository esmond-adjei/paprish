import { expect, test } from "vitest";
import { providerOf } from "./ProviderLogo";

test("a model name gives its provider, whether it comes from a key, a server or an agent", () => {
  expect(providerOf("openai:gpt-6")).toBe("openai");
  expect(providerOf("openai-2:gpt-6")).toBe("openai");
  expect(providerOf("local:qwen4:35b-a3b")).toBe("local");
  expect(providerOf("ollama/qwen3vl:latest")).toBe("ollama");
  expect(providerOf("Anthropic")).toBe("anthropic");
});
