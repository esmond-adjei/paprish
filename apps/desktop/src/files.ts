import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The PDFs named in a command line, as paths or file:// URLs; launchers pass either. */
export function pdfPaths(args: string[], cwd: string): string[] {
  return args.flatMap((arg) => {
    if (arg.startsWith("-")) return [];
    let path = arg;
    if (arg.startsWith("file:")) {
      try {
        path = fileURLToPath(arg);
      } catch {
        return [];
      }
    }
    if (!/\.pdf$/i.test(path)) return [];
    const full = resolve(cwd, path);
    return statSync(full, { throwIfNoEntry: false })?.isFile() ? [full] : [];
  });
}

/** Adds the PDF to the library through the API and gives the paper's id, or throws the reason it was refused. */
export async function addPaper(api: string, token: string, file: string): Promise<string> {
  const body = new FormData();
  const pdf = new Blob([await readFile(file)], { type: "application/pdf" });
  body.append("file", pdf, basename(file));
  const res = await fetch(`${api}/papers`, {
    method: "POST",
    body,
    headers: { "X-Paprish-Token": token },
  }).catch(() => {
    throw new Error("Can't reach Paprish on your computer.");
  });
  if (!res.ok) {
    const { detail } = (await res.json().catch(() => ({}))) as { detail?: unknown };
    throw new Error(typeof detail === "string" ? detail : `Something went wrong (${res.status}).`);
  }
  return ((await res.json()) as { paper: { id: string } }).paper.id;
}
