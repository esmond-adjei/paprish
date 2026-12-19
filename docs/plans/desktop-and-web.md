# Desktop app, hosted web, and sync

Approved 2026-12-19. The desktop app comes first; hosted web and sync follow, and nothing done for the desktop may block them.

## Shape

|          | Desktop (`local` mode)                    | Hosted web (`hosted` mode) |
| -------- | ----------------------------------------- | -------------------------- |
| Window   | Electron, its own Chromium                | Browser                    |
| Database | SQLite file in the user's app-data folder | Postgres, many users       |
| Files    | App-data folder                           | Object storage (S3 or R2)  |
| Models   | Local, Ollama, agent harnesses, own keys  | Hosted API models only     |
| Users    | One, no sign-in; sign-in turns on sync    | Accounts                   |

One repo, one codebase:

```
apps/web       Next.js UI, built standalone for the desktop and deployed for the web
apps/api       FastAPI, PAPRISH_MODE=local|hosted
apps/desktop   Electron: window, starting the API, packaging, updates
packages/      schema, pipeline, llm, speech (as now); sync later
infra/         deploy (web), release (desktop builds and signing)
```

## Decisions

- **Electron**, not Tauri: the UI depends on CSS anchor positioning, popovers, WebGL and the microphone, which the system webview on Linux does not reliably give.
- **SQLAlchemy Core (async)** for the database: one data layer on SQLite (`sqlite+aiosqlite`) and Postgres (`postgresql+asyncpg`). No ORM.
- **Ids** are text and globally unique, so two devices never make the same one (needed for sync). No identity columns.
- **Python is bundled** as a relocatable CPython (python-build-standalone) with the venv installed into it, built per OS in CI.
- **Web app** runs as Next.js `output: "standalone"` under Electron's own Node.
- **Models are not bundled.** Each downloads the first time it is needed.
- **Updates** with electron-updater from GitHub Releases. Linux: AppImage and .deb. macOS: dmg, signed and notarized once an Apple developer account exists. Windows: NSIS installer.

## Desktop contract

Electron starts the API with these environment variables:

| Variable               | Meaning                                                                      |
| ---------------------- | ---------------------------------------------------------------------------- |
| `PAPRISH_MODE=local`   | Single user, local files                                                     |
| `PAPRISH_DATA_DIR`     | App-data folder (Electron's `app.getPath("userData")`)                       |
| `PAPRISH_DATABASE_URL` | `sqlite+aiosqlite:///<data dir>/paprish.db`                                  |
| `PAPRISH_TOKEN`        | Random per launch; the API refuses requests without header `X-Paprish-Token` |
| `PAPRISH_CORS_ORIGINS` | `["http://127.0.0.1:<web port>"]`                                            |
| `PATH`                 | Read from the user's login shell, so agent CLIs and Ollama are found         |

- Electron adds `X-Paprish-Token` to every request to the API port through `session.webRequest.onBeforeSendHeaders`, so fetch, images, EventSource and workers all carry it and the web code needs no auth changes.
- The web app reads the API address at run time from `window.paprish.api` (set by the preload script) before `NEXT_PUBLIC_API_URL`.
- The API binds 127.0.0.1 on a free port. Electron waits for `GET /healthz`, restarts the API if it exits unexpectedly, and stops it on quit.

## Phases

1. **Foundation**, in parallel:
   - Store: port the data layer to SQLAlchemy Core on SQLite and Postgres; fix ids for sync.
   - Shell: `apps/desktop` Electron app that runs in development against the local venv; the token check; runtime API address.
2. **Packaging**: bundled Python, standalone web build, electron-builder, a Linux AppImage that runs on a clean machine; CI for Linux, macOS and Windows.
3. **Review and polish**: open PDFs from the file manager, drag and drop, menus, window state, model downloads with progress.
4. **Hosted web**: accounts, `user_id` on every table, Postgres, object storage, deploy.
5. **Sync**: per-user version counter, changes since N, tombstones, content-addressed PDFs, last edit wins except notes (keep both).
