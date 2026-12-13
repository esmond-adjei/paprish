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

/** A model's own name, without the "Maker / " its logo already shows. */
export const withoutMaker = (name: string) => {
  const cut = name.indexOf(" / ");
  return cut < 0 ? name : name.slice(cut + 3);
};

/** The model a saved answer names, as "provider:model", reduced to the model; its logo shows the maker. */
export const shortModel = (ref: string) => {
  const cut = ref.indexOf(":");
  if (cut < 0) return ref;
  const model = ref.slice(cut + 1);
  if (model === "agent") return ref.slice(0, cut);
  return model.slice(model.indexOf("/") + 1);
};

/** Whose logo a saved answer shows: the maker of an agent's chosen model, else the provider. */
export const answerLogo = (ref: string) => {
  const model = ref.slice(ref.indexOf(":") + 1);
  return model.includes("/") ? model : ref;
};

export function ProviderLogo({ id, name }: { id: string; name: string }) {
  const logo = LOGOS[providerOf(id)];
  if (!logo) {
    return (
      <span
        aria-hidden
        className="grid size-4 shrink-0 place-items-center rounded-xs border border-line-strong text-[0.625rem] leading-none text-muted uppercase"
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
