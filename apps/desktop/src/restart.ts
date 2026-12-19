const DELAYS = [500, 2000, 5000];
export const HEALTHY = 60_000;

/** One child's restart budget; a run that lasts HEALTHY ms forgives the crashes before it. */
export class Restarts {
  private crashes = 0;
  private since = 0;

  started(now = Date.now()): void {
    this.since = now;
  }

  /** Milliseconds to wait before restarting after a crash, or null to give up. */
  next(now = Date.now()): number | null {
    if (now - this.since >= HEALTHY) this.crashes = 0;
    return DELAYS[this.crashes++] ?? null;
  }

  reset(): void {
    this.crashes = 0;
  }
}
