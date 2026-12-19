import { exitWithParent } from "./parent.ts";

// Run as `electron web.cjs <script> ...`; the script sees itself as argv[1], as under plain node.
process.argv.splice(1, 1);
exitWithParent(Number(process.env.PAPRISH_PARENT_PID));
require(process.argv[1] as string);
