const STYLE = `body{font:14px system-ui,sans-serif;margin:0;padding:28px;color:#222;background:#faf8f4}
h1{font-size:17px;margin:0 0 12px}pre{font-size:12px;background:#fff;border:1px solid #ddd;padding:10px;
max-height:220px;overflow:auto;white-space:pre-wrap}a{display:inline-block;margin-top:12px;padding:6px 14px;
background:#222;color:#fff;border-radius:6px;text-decoration:none}`;

export const RETRY = "paprish://retry";

const html = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

const page = (body: string) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><meta charset="utf-8"><title>Paprish</title><style>${STYLE}</style>${body}`,
  )}`;

export const loadingPage = () => page("<h1>Starting Paprish…</h1>");

export function errorPage(what: string, lines: string[]): string {
  return page(
    `<h1>Paprish stopped: ${html(what)}</h1><pre>${html(lines.join("\n")) || "No output."}</pre>` +
      `<a href="${RETRY}">Try again</a>`,
  );
}
