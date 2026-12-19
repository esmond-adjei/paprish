// The web app's icon, put in by the build.
declare const __ICON__: string;
const ICON = __ICON__;

export const RETRY = "paprish://retry";
export const QUIT = "paprish://quit";
export const STATUS_ID = "status";

/** The colours of the app's top bar, kept from the last run so the start screen matches the theme. */
export interface Look {
  color: string;
  symbolColor: string;
}

const html = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

// Terminal colour and cursor codes from the children's output.
const CODES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");
const plain = (lines: string[]) => lines.join("\n").replace(CODES, "");

function isDark(hex: string): boolean {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 128;
}

const LIGHT =
  "--bg:#f4f4f5;--ink:#08129a;--muted:#71717a;--line:#e4e4e7;--btn:#08129a;--on-btn:#fff";
const DARK =
  "--bg:#18181b;--ink:#f4f4f5;--muted:#a1a1aa;--line:#3f3f46;--btn:#e4e4e7;--on-btn:#18181b";

function colors(look: Look | undefined): string {
  if (!look) return `:root{${LIGHT}}@media (prefers-color-scheme:dark){:root{${DARK}}}`;
  return `:root{${isDark(look.color) ? DARK : LIGHT};--bg:${look.color};--muted:${look.symbolColor}}`;
}

const STYLE = `*{box-sizing:border-box}html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;
font:13px/1.4 Inter,system-ui,sans-serif;background:var(--bg);color:var(--muted);text-align:center;
border:1px solid var(--line);-webkit-app-region:drag;user-select:none}
.icon svg{display:block;width:64px;height:64px;border-radius:14px;box-shadow:0 1px 3px rgb(0 0 0/.15)}
.name{margin-top:-2px;font-size:20px;font-weight:600;color:var(--ink)}
.dots{display:grid;grid-template-columns:repeat(3,4px);gap:3px;margin-top:8px;color:var(--ink)}
.dots i{width:4px;height:4px;background:currentColor;opacity:.2;animation:wave 1.2s ease-in-out infinite}
@keyframes wave{0%,100%{opacity:.2}40%{opacity:1}}
@media (prefers-reduced-motion:reduce){.dots i{animation:none;opacity:.6}}
p{margin:0}.what{font-size:14px;font-weight:600;color:var(--ink)}
details{width:100%;max-width:460px;text-align:left}summary{cursor:pointer;-webkit-app-region:no-drag}
pre{max-height:140px;margin:8px 0 0;padding:8px;overflow:auto;white-space:pre-wrap;border:1px solid var(--line);
border-radius:6px;font:11px/1.45 ui-monospace,monospace;-webkit-app-region:no-drag;user-select:text}
.actions{display:flex;gap:8px}a{padding:6px 14px;border:1px solid var(--line);border-radius:6px;color:var(--ink);
text-decoration:none;-webkit-app-region:no-drag}a.main{background:var(--btn);border-color:var(--btn);color:var(--on-btn)}`;

const DOTS = Array.from(
  { length: 9 },
  (_, i) => `<i style="animation-delay:${((i % 3) + Math.floor(i / 3)) * 120}ms"></i>`,
).join("");

const page = (look: Look | undefined, body: string) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><meta charset="utf-8"><title>Paprish</title><style>${colors(look)}${STYLE}</style>` +
      `<div class="icon">${ICON}</div><div class="name">paprish</div>${body}`,
  )}`;

export const loadingPage = (look?: Look) =>
  page(
    look,
    `<div class="dots" aria-hidden="true">${DOTS}</div><p id="${STATUS_ID}" role="status">Starting</p>`,
  );

export function errorPage(what: string, lines: string[], look?: Look): string {
  return page(
    look,
    `<p class="what">Paprish stopped: ${html(what)}</p>` +
      `<details><summary>Details</summary><pre>${html(plain(lines)) || "No output."}</pre></details>` +
      `<div class="actions"><a class="main" href="${RETRY}">Try again</a><a href="${QUIT}">Quit</a></div>`,
  );
}
