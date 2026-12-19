import { splitMath } from "@/lib/math";

const GREEK = [
  "alpha",
  "beta",
  "gamma",
  "delta",
  "epsilon",
  "zeta",
  "eta",
  "theta",
  "iota",
  "kappa",
  "lambda",
  "mu",
  "nu",
  "xi",
  "pi",
  "rho",
  "sigma",
  "tau",
  "upsilon",
  "phi",
  "chi",
  "psi",
  "omega",
];

const COMMANDS: Record<string, string> = {
  ...Object.fromEntries(
    GREEK.flatMap((g) => [
      [g, g],
      [g[0]?.toUpperCase() + g.slice(1), g],
    ]),
  ),
  varepsilon: "epsilon",
  vartheta: "theta",
  varphi: "phi",
  cdot: "times",
  times: "times",
  div: "divided by",
  pm: "plus or minus",
  leq: "is at most",
  le: "is at most",
  geq: "is at least",
  ge: "is at least",
  neq: "is not equal to",
  ne: "is not equal to",
  approx: "is about",
  sim: "is about",
  propto: "is proportional to",
  equiv: "is defined as",
  in: "in",
  notin: "not in",
  subset: "a subset of",
  subseteq: "a subset of",
  cup: "union",
  cap: "intersection",
  to: "to",
  rightarrow: "to",
  mapsto: "maps to",
  Rightarrow: "implies",
  implies: "implies",
  infty: "infinity",
  partial: "partial",
  nabla: "the gradient of",
  sum: "the sum of",
  prod: "the product of",
  int: "the integral of",
  log: "log",
  ln: "natural log",
  exp: "exp",
  max: "max",
  min: "min",
  arg: "arg",
  sin: "sine",
  cos: "cosine",
  tan: "tangent",
  forall: "for all",
  exists: "there is",
  ldots: "and so on",
  cdots: "and so on",
  dots: "and so on",
  top: "transpose",
  intercal: "transpose",
  mid: "given",
  lVert: "the norm of",
  rVert: "",
};

const SYMBOLS: [RegExp, string][] = [
  [/≤/g, " is at most "],
  [/≥/g, " is at least "],
  [/≠/g, " is not equal to "],
  [/[≈~]/g, " about "],
  [/±/g, " plus or minus "],
  [/[×·]/g, " times "],
  [/→/g, " to "],
  [/(\d)\s*%/g, "$1 percent"],
  [/\bO\(([^()]*)\)/g, "order $1"],
  [/²/g, " squared"],
  [/³/g, " cubed"],
];

const ABBREVIATIONS: [RegExp, string][] = [
  [/\be\.g\.,?/gi, "for example,"],
  [/\bi\.e\.,?/gi, "that is,"],
  [/\bet al\./gi, "and colleagues"],
  [/\bvs\.?(?=\s)/gi, "versus"],
  [/\bcf\./gi, "compare"],
  [/\bFigs?\.\s*(?=\d)/g, "figure "],
  [/\bEqs?\.\s*(?=\d)/g, "equation "],
  [/\bSec\.\s*(?=\d)/g, "section "],
];

/** One argument after a command: a braced group, a command, or one character. */
function argument(tex: string, at: number): [string, number] {
  while (tex[at] === " ") at++;
  if (tex[at] === "{") {
    let depth = 0;
    for (let i = at; i < tex.length; i++) {
      if (tex[i] === "{") depth++;
      else if (tex[i] === "}" && --depth === 0) return [tex.slice(at + 1, i), i + 1];
    }
    return [tex.slice(at + 1), tex.length];
  }
  const command = /^\\[a-zA-Z]+/.exec(tex.slice(at));
  if (command) return [command[0], at + command[0].length];
  return [tex[at] ?? "", at + 1];
}

// After one of these, a minus sign is a negative sign.
const OPERATORS = /^(equals|plus|minus|times|over|is .*|,|the .* of|sub .*|to the power.*)$/;

const short = (words: string) => !/\s/.test(words.trim());

function power(exponent: string): string {
  const e = exponent.trim();
  if (e === "2") return "squared";
  if (e === "3") return "cubed";
  if (/^\\(top|intercal)$|^T$/.test(e)) return "transpose";
  if (e === "-1") return "inverse";
  if (e === "*") return "star";
  if (/^'+$/.test(e)) return "prime";
  return `to the power ${words(e)}`;
}

/** Reads LaTeX as a person would say it aloud. */
export function words(tex: string): string {
  const out: string[] = [];
  let i = 0;
  while (i < tex.length) {
    const c = tex[i] as string;
    if (c === "\\") {
      const name = /^\\([a-zA-Z]+|.)/.exec(tex.slice(i))?.[1] ?? "";
      i += name.length + 1;
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const [top, a] = argument(tex, i);
        const [bottom, b] = argument(tex, a);
        i = b;
        const t = words(top);
        const d = words(bottom);
        out.push(short(t) && short(d) ? `${t} over ${d}` : `the fraction ${t}, over ${d},`);
      } else if (name === "sqrt") {
        const [inside, a] = argument(tex, i);
        i = a;
        out.push(`the square root of ${words(inside)}`);
      } else if (
        /^(text|mathrm|mathbf|mathit|mathsf|mathcal|boldsymbol|operatorname)$/.test(name)
      ) {
        const [inside, a] = argument(tex, i);
        i = a;
        out.push(words(inside));
      } else if (name === "mathbb") {
        const [inside, a] = argument(tex, i);
        i = a;
        out.push(inside === "E" ? "the expected value of" : inside === "R" ? "the reals" : inside);
      } else if (/^(hat|bar|tilde|vec|dot)$/.test(name)) {
        const [inside, a] = argument(tex, i);
        i = a;
        out.push(`${words(inside)} ${name === "vec" ? "vector" : name}`);
      } else if (name === "|") {
        out.push("norm");
      } else if (COMMANDS[name] !== undefined) {
        out.push(COMMANDS[name]);
      }
      // Spacing, sizing and \left \right say nothing.
    } else if (c === "^" || c === "_") {
      const [arg, a] = argument(tex, i + 1);
      i = a;
      out.push(c === "^" ? power(arg) : `sub ${words(arg)}`);
    } else if (c === "=") {
      out.push("equals");
      i++;
    } else if (c === "+") {
      out.push("plus");
      i++;
    } else if (c === "-") {
      const after = out.at(-1);
      out.push(after === undefined || OPERATORS.test(after) ? "negative" : "minus");
      i++;
    } else if (c === "<" || c === ">") {
      out.push(c === "<" ? "is less than" : "is greater than");
      i++;
    } else if (c === "/") {
      out.push("over");
      i++;
    } else if (c === "'") {
      out.push("prime");
      i++;
    } else if (c === ",") {
      out.push(",");
      i++;
    } else if (/[a-zA-Z0-9.]/.test(c)) {
      const run = /^[a-zA-Z]+|^[0-9.]+/.exec(tex.slice(i))?.[0] ?? c;
      i += run.length;
      // A run of letters in math is a product of symbols, except a known word like softmax.
      out.push(
        /^[a-zA-Z]{2,}$/.test(run) && !/^[a-z]{4,}$/.test(run) ? run.split("").join(" ") : run,
      );
    } else {
      i++;
    }
  }
  return out.join(" ").replace(/\s+,/g, ",").replace(/,+/g, ",").replace(/\s+/g, " ").trim();
}

const ends = (line: string) => (/[.!?:;,]$/.test(line) ? line : `${line}.`);

// Written in capitals but said as words, so never spelled out.
const SAID_AS_WORDS = new Set([
  "adam",
  "bert",
  "bleu",
  "coco",
  "covid",
  "cuda",
  "gan",
  "glue",
  "laser",
  "lidar",
  "lora",
  "nasa",
  "radar",
  "relu",
  "rouge",
  "sift",
  "squad",
  "unet",
  "yolo",
]);

const letters = (word: string) => word.toUpperCase().split("").join("-");

/** A paper's own short forms, from its glossary: "mec" for Mobile Edge Computing. */
export function abbreviations(terms: { term: string; forms: string[] }[]): Set<string> {
  const out = new Set<string>();
  for (const t of terms)
    for (const f of [t.term, ...t.forms])
      if (/^[A-Za-z]{2,6}$/.test(f) && f === f.toUpperCase()) out.add(f.toLowerCase());
      else if (/^[a-z]{2,6}$/.test(f) && t.term.length > f.length + 3) out.add(f);
  return out;
}

/** Kokoro reads "MEC" as a word and "IoT" as "eot"; spelled with hyphens it says each letter. */
function spellOut(s: string, own?: ReadonlySet<string>): string {
  let out = s.replace(
    /\b([A-Z])([aeiou])([A-Z])(s?)\b/g,
    (_, a, b, c, plural) => `${letters(a + b + c)}${plural}`,
  );
  if (!own?.size) return out;
  out = out.replace(/\b([A-Z]{2,6}?)(s?)\b/g, (whole, word: string, plural: string) => {
    const key = word.toLowerCase();
    const known = own.has(key) || own.has(whole.toLowerCase());
    return known && /[AEIOU]/.test(word) && !SAID_AS_WORDS.has(key)
      ? `${letters(word)}${plural}`
      : whole;
  });
  return out;
}

/** An answer as a voice should read it: no citation marks, markup or links, math in words. */
export function speakable(text: string, own?: ReadonlySet<string>): string {
  const prose = splitMath(text)
    .map((p) => {
      if (!p.math) return p.text;
      const said = words(p.tex);
      return p.display ? `\n${ends(said)}\n` : said;
    })
    .join("");
  let s = prose
    .replace(/\s*\[s\d{4}\]/g, "")
    .replace(/\s*\[fig[0-9a-z_-]+\]/gi, "")
    .replace(/\s*\[\d+(?:\s*[-–,]\s*\d+)*\]/g, "")
    .replace(/\[([^\]]+)\]\((?:https?:)?[^)]+\)/g, "$1")
    .replace(/<?https?:\/\/[^\s)>]*[^\s)>.,;:!?]>?/g, "a link")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__|\*)(\S(?:.*?\S)?)\1/g, "$2")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "");
  s = spellOut(s, own);
  for (const [pattern, said] of [...SYMBOLS, ...ABBREVIATIONS]) s = s.replace(pattern, said);
  // Each line or list item is its own sentence, so the voice pauses between them.
  return s
    .split(/\n+/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .map(ends)
    .join(" ")
    .replace(/\s+([.,;:!?])/g, "$1");
}
