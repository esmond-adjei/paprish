export type MathPiece =
  | { math: false; text: string }
  | { math: true; tex: string; display: boolean };

// $$..$$, \[..\], \(..\), then $..$ only when it hugs its content, so "$5 and $10" stays prose.
const MATH =
  /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?=\S)((?:\\\$|[^$\n])+?)(?<=\S)\$(?!\d)/g;

/** Splits model text into prose and LaTeX math, in order. */
export function splitMath(text: string): MathPiece[] {
  const out: MathPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(MATH)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ math: false, text: text.slice(last, at) });
    const display = m[1] !== undefined || m[2] !== undefined;
    out.push({ math: true, tex: (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").trim(), display });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ math: false, text: text.slice(last) });
  return out;
}

export const hasMath = (text: string) => splitMath(text).some((p) => p.math);

const SYMBOLS: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  varepsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  mp: "∓",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  approx: "≈",
  sim: "∼",
  simeq: "≃",
  equiv: "≡",
  propto: "∝",
  infty: "∞",
  sum: "Σ",
  prod: "Π",
  int: "∫",
  partial: "∂",
  nabla: "∇",
  in: "∈",
  notin: "∉",
  subset: "⊂",
  subseteq: "⊆",
  cup: "∪",
  cap: "∩",
  forall: "∀",
  exists: "∃",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  Rightarrow: "⇒",
  Leftrightarrow: "⇔",
  mapsto: "↦",
  ldots: "…",
  cdots: "⋯",
  dots: "…",
  log: "log",
  exp: "exp",
  max: "max",
  min: "min",
  arg: "arg",
  sin: "sin",
  cos: "cos",
  tanh: "tanh",
  softmax: "softmax",
  top: "ᵀ",
  circ: "∘",
  odot: "⊙",
  oplus: "⊕",
  otimes: "⊗",
  lvert: "|",
  rvert: "|",
  vert: "|",
  Vert: "‖",
  langle: "⟨",
  rangle: "⟩",
  mid: "|",
  star: "⋆",
};
const SUP: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "=": "⁼",
  "(": "⁽",
  ")": "⁾",
  n: "ⁿ",
  i: "ⁱ",
  T: "ᵀ",
  k: "ᵏ",
  d: "ᵈ",
  t: "ᵗ",
  "*": "*",
  "′": "′",
};
const SUB: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "-": "₋",
  "=": "₌",
  "(": "₍",
  ")": "₎",
  a: "ₐ",
  e: "ₑ",
  i: "ᵢ",
  j: "ⱼ",
  k: "ₖ",
  n: "ₙ",
  o: "ₒ",
  t: "ₜ",
  x: "ₓ",
  m: "ₘ",
  l: "ₗ",
  p: "ₚ",
  s: "ₛ",
  r: "ᵣ",
  h: "ₕ",
  v: "ᵥ",
  u: "ᵤ",
};

const script = (body: string, table: Record<string, string>, mark: string) => {
  const chars = [...body];
  return chars.every((c) => table[c]) ? chars.map((c) => table[c]).join("") : `${mark}(${body})`;
};

/** Reads one {group} or a single token at i; returns its text and where it ends. */
function group(s: string, i: number): [string, number] {
  if (s[i] === "{") {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      if (s[j] === "{") depth++;
      else if (s[j] === "}" && --depth === 0) return [s.slice(i + 1, j), j + 1];
    }
    return [s.slice(i + 1), s.length];
  }
  if (s[i] === "\\") {
    const m = /^\\[a-zA-Z]+/.exec(s.slice(i));
    if (m) return [m[0], i + m[0].length];
  }
  return [s[i] ?? "", i + 1];
}

/** LaTeX to plain Unicode, for text that cannot run KaTeX: canvas labels and compact lists. */
export function texToUnicode(tex: string): string {
  let out = "";
  let i = 0;
  while (i < tex.length) {
    const c = tex[i] as string;
    if (c === "^" || c === "_") {
      const [body, end] = group(tex, i + 1);
      const inner = texToUnicode(body);
      out += script(inner, c === "^" ? SUP : SUB, c);
      i = end;
    } else if (c === "\\") {
      const m = /^\\([a-zA-Z]+|.)/.exec(tex.slice(i));
      const name = m?.[1] ?? "";
      i += m?.[0].length ?? 1;
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const [a, ea] = group(tex, i);
        const [b, eb] = group(tex, ea);
        const wrap = (x: string) => (/^[\w.]+$/.test(x) ? x : `(${x})`);
        out += `${wrap(texToUnicode(a))}/${wrap(texToUnicode(b))}`;
        i = eb;
      } else if (name === "sqrt") {
        const [a, ea] = group(tex, i);
        const inner = texToUnicode(a);
        out += inner.length > 1 ? `√(${inner})` : `√${inner}`;
        i = ea;
      } else if (
        /^(math\w+|text\w*|operatorname|boldsymbol|bm|hat|bar|tilde|vec|overline)$/.test(name)
      ) {
        const [a, ea] = group(tex, i);
        const inner = texToUnicode(a);
        out +=
          name === "hat" ? `${inner}̂` : name === "bar" || name === "overline" ? `${inner}̄` : inner;
        i = ea;
      } else if (name === "left" || name === "right" || name === "big" || name === "Big") {
        // Sizing only; the delimiter that follows is kept.
      } else if (name === "," || name === ";" || name === ":" || name === " " || name === "quad") {
        out += " ";
      } else if (name === "{" || name === "}" || name === "%" || name === "$" || name === "_") {
        out += name;
      } else {
        const symbol = SYMBOLS[name] ?? name;
        out += symbol;
        // TeX ends a command name at a space; after a letter like λ that space is not part of the text.
        if (/^\p{L}$/u.test(symbol) && tex[i] === " " && /\p{L}/u.test(tex[i + 1] ?? "")) i++;
      }
    } else if (c === "{" || c === "}") {
      i++;
    } else if (c === "~") {
      out += " ";
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Model text with its math written out in Unicode. */
export function plainMath(text: string): string {
  if (!text.includes("$") && !text.includes("\\")) return text;
  return splitMath(text)
    .map((p) => (p.math ? texToUnicode(p.tex) : p.text))
    .join("");
}
