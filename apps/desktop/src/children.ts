import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import type { Writable } from "node:stream";
import type { Command } from "./start.ts";

const TAIL = 40;

export class Child {
  readonly tail: string[] = [];
  private proc: ChildProcess | undefined;

  constructor(
    readonly name: string,
    private log: Writable,
  ) {}

  start(command: Command, env: NodeJS.ProcessEnv, onExit: (code: number | null) => void): void {
    const proc = spawn(command.cmd, command.args, {
      cwd: command.cwd,
      env: { ...env, ...command.env },
      // Its own process group, so stopping it also stops uv's python and next's workers.
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    this.proc = proc;
    const take = (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (!line) continue;
        this.log.write(`[${this.name}] ${line}\n`);
        this.tail.push(line);
      }
      this.tail.splice(0, this.tail.length - TAIL);
    };
    proc.stdout?.on("data", take);
    proc.stderr?.on("data", take);
    proc.on("error", (err) => take(Buffer.from(String(err))));
    proc.on("exit", (code) => {
      if (this.proc !== proc) return;
      this.proc = undefined;
      onExit(code);
    });
  }

  get running(): boolean {
    return this.proc !== undefined;
  }

  async stop(grace = 4000): Promise<void> {
    const proc = this.proc;
    this.proc = undefined;
    if (!proc?.pid || proc.exitCode !== null) return;
    const exited = new Promise<void>((done) => proc.once("exit", () => done()));
    signal(proc.pid, "SIGTERM");
    const late = setTimeout(() => proc.pid && signal(proc.pid, "SIGKILL"), grace);
    await exited;
    clearTimeout(late);
  }

  kill(): void {
    if (this.proc?.pid) signal(this.proc.pid, "SIGKILL");
    this.proc = undefined;
  }
}

function signal(pid: number, sig: NodeJS.Signals): void {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, sig);
  } catch {
    // Already gone.
  }
}
