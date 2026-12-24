# Set up Paprish

Run Paprish on your own computer and open it in your browser. It is made for one person and has no login, so do not make it available on the internet.

## 1. Install the tools

| Tool                                                          | Version             |
| ------------------------------------------------------------- | ------------------- |
| [Docker](https://docs.docker.com/get-docker/)                 | any recent, running |
| [uv](https://docs.astral.sh/uv/getting-started/installation/) | any recent          |
| [Node.js](https://nodejs.org/)                                | 24                  |
| [pnpm](https://pnpm.io/installation)                          | 10                  |
| Git and Make                                                  | any                 |

uv installs Python. Allow 8 GB of memory and about 6 GB of disk. On Windows, do everything inside [WSL 2](https://learn.microsoft.com/windows/wsl/install).

## 2. Start it

```sh
git clone https://github.com/esmond-adjei/paprish.git
cd paprish
make install    # Python and JavaScript packages
make up         # the database; the first run downloads it
make serve      # builds the app, then runs it
```

Open http://localhost:3000. Press Ctrl+C to stop.

Add papers with the **+** button, read them, highlight and take notes. Maps, chat and questions need a model.

## 3. Connect a model

Choose one of these. Change it at any time in Settings.

**A hosted model (easiest).** In **Settings > Connections**, choose **Connect a provider**, paste your API key and pick the models you want. Then choose one under **Settings > Models**. You pay the provider for what you use, and it receives the text of the papers you use it on.

**A model on your own machine (free and private).** Install [Ollama](https://ollama.com/download) and pull a model your graphics card can hold. Set a context length large enough for a whole paper:

```sh
OLLAMA_CONTEXT_LENGTH=64000 ollama serve
ollama pull <model>
```

Then choose it under **Settings > Models**. The default, `qwen4:35b-a3b`, is a 37 GB download. Smaller models work, but the maps are less complete and less accurate.

**A coding agent you already use.** Claude Code, Codex, Gemini CLI and others can build maps and answer questions. Connect one under **Settings > Connections > Connect an agent**. Then choose it, or one of its models, under **Settings > Models**. A map takes a dozen or more requests, which count against your plan with that agent.

## 4. Optional extras

| To                                             | Do this                                                                     |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| Check your maps faster, at less cost           | `make models` (280 MB, includes the PDF reader)                             |
| Search your library by meaning, not just words | `ollama pull qwen3-embedding:8b` (4.7 GB)                                   |
| Bring in your Zotero papers                    | **Settings > Connections**                                                  |
| Listen to your papers                          | **Settings > Voice** (121 MB)                                               |
| Dictate instead of typing                      | **Settings > Voice** (about 670 MB; uses up to 2 GB of memory while in use) |

## Day to day

```sh
make up && make serve    # start
make down                # stop the database; your data stays
git pull && make install # update, then start again
```

**Your data** is stored in two places: the `data/` folder (PDFs, pictures, API keys) and the Docker volume `paprish_pgdata` (everything else). Back up both:

```sh
tar czf paprish-files.tgz data
docker compose exec -T postgres pg_dump -U paprish paprish > paprish.sql
```

To restore it, unpack the files, run `make up`, and load the database before starting the app for the first time:

```sh
docker compose exec -T postgres psql -U paprish paprish < paprish.sql
```

`docker compose down -v` deletes the database. Use `make down` to stop without losing data.

**Without Docker**, the library can live in a single SQLite file. Set `PAPRISH_DATABASE_URL=sqlite+aiosqlite:///<absolute path>/paprish.db` in `.env`; the file is made on first start. To move an existing library into one, run this once with the app stopped (it brings the Postgres tables up to date first, as the app does when it starts):

```sh
uv run python -m paprish_api.copy_db postgresql://paprish:paprish@localhost:5434/paprish sqlite+aiosqlite:///$PWD/data/paprish.db
```

## Desktop app (in development)

```sh
make desktop
```

It opens Paprish in its own window and starts the API and web app on free ports, so it runs beside `make dev`. Its files and log (`logs/desktop.log`) go in `~/.config/Paprish Dev` on Linux.

| Variable                       | Use                                                              |
| ------------------------------ | ---------------------------------------------------------------- |
| `PAPRISH_DESKTOP_DATA`         | Another data folder                                              |
| `PAPRISH_DESKTOP_DATABASE_URL` | Another database; the default is `paprish.db` in the data folder |
| `PAPRISH_DESKTOP_WEB=start`    | Serve the last `pnpm build` instead of the dev server            |

## When something is wrong

Check **Settings > Status** first. It lists which parts are running.

| What you see                            | What to do                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| "Can't reach Paprish on your computer"  | Is `make serve` still running? Is another program using port 8000 or 3000?                              |
| Library is not running                  | `make up`, then wait a few seconds                                                                      |
| Port 5434 is taken                      | `cp .env.example .env`, then change the port and its URL together                                       |
| A map fails: the model didn't answer    | Check the model under **Settings > Models**. "Not answering" means it can't be reached                  |
| Your maps miss most of the paper        | Your model is cutting the text short; raise `OLLAMA_CONTEXT_LENGTH`                                     |
| A model "ran out of room", or is slow   | Check `ollama ps` on its computer. `CONTEXT` should be 64000, and `PROCESSOR` should say GPU            |
| Your papers have no sections or figures | See the note under this table                                                                           |
| Your Ollama runs on another computer    | Set `PAPRISH_LLM_PROVIDERS__LOCAL__BASE_URL` in `.env`                                                  |

**Papers with no sections or figures** were added while the PDF reader was not ready. Paprish downloads it (37 MB) with your first paper, so check your connection and that **Settings > Status** shows **PDF reader** as ready. Then delete the paper for good and add it again. This also deletes its map, notes and highlights, so save any you want to keep first.

**Another computer that calls the API** is refused until you list the name or address it uses in `.env`: `PAPRISH_ALLOWED_HOSTS=["my-server"]`. This computer always works.

To change the code, read [ARCHITECTURE.md](ARCHITECTURE.md).
