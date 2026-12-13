import type { CSSProperties } from "react";

/** File in public/logos, and a tint for one-colour logos; one-colour logos without a tint follow the text. */
type Logo = { file: string; tint?: string; mono?: boolean };

const CLAUDE = { file: "claude-color" };
const GEMINI = { file: "gemini-color" };
const OLLAMA = { file: "ollama", mono: true };
const COPILOT = { file: "githubcopilot", mono: true };

const LOGOS: Record<string, Logo> = {
  anthropic: CLAUDE,
  claude: CLAUDE,
  "claude-code": { file: "claudecode-color" },
  openai: { file: "openai", mono: true },
  openrouter: { file: "openrouter-color" },
  google: GEMINI,
  gemini: GEMINI,
  groq: { file: "groq", mono: true, tint: "#f55036" },
  mistral: { file: "mistral-color" },
  deepseek: { file: "deepseek-color" },
  together: { file: "together-color" },
  togetherai: { file: "together-color" },
  xai: { file: "xai", mono: true },
  local: OLLAMA,
  ollama: OLLAMA,
  opencode: { file: "opencode", mono: true },
  codex: { file: "codex-color" },
  copilot: COPILOT,
  "github-copilot": COPILOT,
};

/** The provider key in a model name: the part before ":" or "/", without a "-2" a second connection gets. */
export const providerOf = (ref: string) =>
  (ref.split(/[:/]/, 1)[0] ?? "").toLowerCase().replace(/-\d+$/, "");

export function ProviderLogo({ id, name }: { id: string; name: string }) {
  const logo = LOGOS[providerOf(id)];
  if (!logo) {
    return (
      <span
        aria-hidden
        className="grid size-4 shrink-0 place-items-center border border-line-strong text-[0.625rem] leading-none text-muted uppercase"
      >
        {name.trim().charAt(0) || "?"}
      </span>
    );
  }
  const url = `url(/logos/${logo.file}.svg)`;
  const style: CSSProperties = logo.mono
    ? {
        maskImage: url,
        maskSize: "contain",
        maskRepeat: "no-repeat",
        maskPosition: "center",
        backgroundColor: logo.tint ?? "currentColor",
      }
    : {
        backgroundImage: url,
        backgroundSize: "contain",
        backgroundRepeat: "no-repeat",
        backgroundPosition: "center",
      };
  return <span aria-hidden className="size-4 shrink-0" style={style} />;
}
