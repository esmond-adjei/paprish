export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Exits this process once `pid` is gone, so a killed desktop app leaves nothing running. */
export function exitWithParent(
  pid: number,
  every = 1000,
  exit: () => void = () => process.exit(0),
): void {
  if (!pid) return;
  const timer = setInterval(() => {
    if (alive(pid)) return;
    clearInterval(timer);
    exit();
  }, every);
  timer.unref();
}
