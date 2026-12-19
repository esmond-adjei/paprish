const DELAYS = [500, 2000, 5000];

/** Milliseconds to wait before restart number `attempt` (from 0), or null to give up. */
export function restartDelay(attempt: number): number | null {
  return DELAYS[attempt] ?? null;
}
