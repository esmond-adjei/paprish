import { join } from "node:path";

type Env = Record<string, string | undefined>;

export interface Launch {
  base: Env;
  path: string;
  dataDir: string;
  databaseUrl?: string | undefined;
  token: string;
  apiPort: number;
  webPort: number;
  parentPid: number;
}

export const origin = (port: number) => `http://127.0.0.1:${port}`;

export function sqliteUrl(dataDir: string): string {
  // SQLAlchemy percent-decodes the path and reads `?` as the start of the query.
  const path = join(dataDir, "paprish.db").replaceAll("%", "%25").replaceAll("?", "%3F");
  return `sqlite+aiosqlite:///${path}`;
}

function clean(l: Launch): Env {
  const env: Env = { ...l.base, PATH: l.path, PAPRISH_PARENT_PID: String(l.parentPid) };
  // ROS and similar installs leak site-packages into the venv through it.
  delete env.PYTHONPATH;
  return env;
}

export function apiEnv(l: Launch): Env {
  return {
    ...clean(l),
    PAPRISH_MODE: "local",
    PAPRISH_DATA_DIR: l.dataDir,
    PAPRISH_DATABASE_URL: l.databaseUrl ?? sqliteUrl(l.dataDir),
    PAPRISH_TOKEN: l.token,
    PAPRISH_CORS_ORIGINS: JSON.stringify([origin(l.webPort)]),
  };
}

export function webEnv(l: Launch): Env {
  return {
    ...clean(l),
    NEXT_PUBLIC_API_URL: origin(l.apiPort),
    NEXT_TELEMETRY_DISABLED: "1",
    PORT: String(l.webPort),
    HOSTNAME: "127.0.0.1",
    PAPRISH_NEXT_DIST: ".next-desktop",
  };
}
