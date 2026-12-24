import { spawn, spawnSync } from "node:child_process";
import type { Writable } from "node:stream";
import { utilityProcess } from "electron";
import type { Command } from "./start.ts";

const TAIL = 40;

interface Proc {
  streams: (NodeJS.ReadableStream | null)[];
  signal: (sig: NodeJS.Signals) => void;
  onExit: (done: (code: number | null) => void) => void;
  onError: (done: (err: string) => void) => void;
}

function spawned(command: Command, env: NodeJS.ProcessEnv): Proc {
  const proc = spawn(command.cmd, command.args, {
    cwd: command.cwd,
    env: { ...env, ...command.env },
    // Its own process group, so stopping it also stops uv's python and next's workers.
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  return {
    streams: [proc.stdout, proc.stderr],
    signal: (sig) => proc.pid && signal(proc.pid, sig),
    onExit: (done) => {
      proc.on("exit", done);
      // A command that can't start emits only an error.
      proc.on("error", () => proc.pid === undefined && done(null));
    },
    onError: (done) => proc.on("error", (err) => done(String(err))),
  };
}

function forked(command: Command, env: NodeJS.ProcessEnv): Proc {
  const proc = utilityProcess.fork(command.cmd, command.args, {
    cwd: command.cwd,
    env: { ...env, ...command.env },
    stdio: "pipe",
    serviceName: "Paprish web",
  });
  return {
    streams: [proc.stdout, proc.stderr],
    signal: (sig) =>
      sig === "SIGKILL" && proc.pid && process.platform !== "win32"
        ? signal(proc.pid, sig, false)
        : proc.kill(),
    onExit: (done) => proc.on("exit", done),
    onError: (done) => proc.on("error", (type, location) => done(`${type} at ${location}`)),
  };
}

export class Child {
  readonly tail: string[] = [];
  private proc: Proc | undefined;
  private exited: Promise<void> | undefined;

  /** `ask` requests a graceful exit on Windows, which has no SIGTERM. */
  constructor(
    readonly name: string,
    private log: Writable,
    private ask?: () => Promise<unknown>,
  ) {}

  start(command: Command, env: NodeJS.ProcessEnv, onExit: (code: number | null) => void): void {
    const proc = command.fork ? forked(command, env) : spawned(command, env);
    this.proc = proc;
    const take = (chunk: Buffer | string) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (!line) continue;
        this.log.write(`[${this.name}] ${line}\n`);
        this.tail.push(line);
      }
      this.tail.splice(0, this.tail.length - TAIL);
    };
    for (const s of proc.streams) s?.on("data", take);
    proc.onError(take);
    this.exited = new Promise((done) =>
      proc.onExit((code) => {
        done();
        if (this.proc !== proc) return;
        this.proc = undefined;
        onExit(code);
      }),
    );
  }

  async stop(grace = 4000): Promise<void> {
    const { proc, exited } = this;
    this.proc = undefined;
    if (!proc || !exited) return;
    const late = setTimeout(() => proc.signal("SIGKILL"), grace);
    if (process.platform === "win32" && this.ask)
      await this.ask().catch(() => proc.signal("SIGKILL"));
    else proc.signal("SIGTERM");
    await exited;
    clearTimeout(late);
  }

  kill(): void {
    this.proc?.signal("SIGKILL");
    this.proc = undefined;
  }
}

function signal(pid: number, sig: NodeJS.Signals, group = true): void {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    return;
  }
  try {
    process.kill(group ? -pid : pid, sig);
  } catch {
    // Already gone.
  }
}
