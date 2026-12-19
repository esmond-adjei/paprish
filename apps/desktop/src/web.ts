import { exitWithParent } from "./parent.ts";

// Run as `<node> web.cjs <script> ...`; the script sees itself as argv[1], as under plain node.
process.argv.splice(1, 1);
exitWithParent(Number(process.env.PAPRISH_PARENT_PID), 1000, () => {
  try {
    // In development this wrapper leads its own process group, which holds next dev's workers.
    if (process.platform !== "win32") process.kill(-process.pid, "SIGTERM");
  } catch {}
  process.exit(0);
});
require(process.argv[1] as string);
