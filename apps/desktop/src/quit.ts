interface Closable {
  isDestroyed(): boolean;
  close(): void;
  destroy(): void;
  once(event: "closed", done: () => void): unknown;
}

const REFUSES = 2000;
const ARRIVES = 300;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Closes the windows, dropping any that won't close, and gives their pages' last requests time to reach the API. */
export async function closeWindows(
  windows: Closable[],
  refuses = REFUSES,
  arrives = ARRIVES,
): Promise<void> {
  const open = windows.filter((w) => !w.isDestroyed());
  const closed = Promise.all(open.map((w) => new Promise<void>((done) => w.once("closed", done))));
  for (const w of open) w.close();
  await Promise.race([closed, wait(refuses)]);
  for (const w of open) if (!w.isDestroyed()) w.destroy();
  await wait(arrives);
}
