import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const MARK = "__PAPRISH_PATH__";

/** The PATH between the markers, ignoring whatever the shell's rc files print around it. */
export function parsePath(output: string): string | undefined {
  const start = output.indexOf(MARK);
  const end = output.indexOf(MARK, start + MARK.length);
  if (start < 0 || end < 0) return undefined;
  return output.slice(start + MARK.length, end).trim() || undefined;
}

/** Apps started from a desktop launcher miss the PATH set in shell rc files, where agent CLIs live. */
export function loginPath(fallback = process.env.PATH ?? "", timeout = 3000): Promise<string> {
  const shell = process.env.SHELL;
  if (process.platform === "win32" || !shell) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    execFile(
      shell,
      ["-ilc", `printf '${MARK}%s${MARK}' "$PATH"`],
      { timeout, env: { ...process.env, DISABLE_AUTO_UPDATE: "true" } },
      (_err, stdout) => resolve(parsePath(String(stdout ?? "")) ?? fallback),
    );
  });
}

/** The PATH saved at the last launch, refreshed for the next; the shell is only waited for on the first. */
export async function savedLoginPath(file: string, read = loginPath): Promise<string> {
  const refresh = read().then((path) => {
    try {
      writeFileSync(file, path);
    } catch {}
    return path;
  });
  try {
    return readFileSync(file, "utf8") || (await refresh);
  } catch {
    return refresh;
  }
}
