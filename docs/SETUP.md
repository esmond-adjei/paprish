# Set up Paprish

Paprish runs on your own computer and opens in your browser. It is for one person: there are no accounts, so keep it on your machine and do not put it on the internet.

## 1. Install the tools

| Tool                                                          | Version             |
| ------------------------------------------------------------- | ------------------- |
| [Docker](https://docs.docker.com/get-docker/)                 | any recent, running |
| [uv](https://docs.astral.sh/uv/getting-started/installation/) | any recent          |
| [Node.js](https://nodejs.org/)                                | 24                  |
| [pnpm](https://pnpm.io/installation)                          | 10                  |
| Git and Make                                                  | any                 |

uv fetches Python 3.14 by itself. Plan for 8 GB of memory and about 5 GB of disk. On Windows, do everything inside [WSL 2](https://learn.microsoft.com/windows/wsl/install).

## 2. Start it

```sh
git clone https://github.com/esmond-adjei/paprish.git
cd paprish
make install    # Python and JavaScript packages
make up         # database and PDF parser; the first run fetches about 2.4 GB
make serve      # builds the app, then runs it
```

Open http://localhost:3000. Ctrl+C stops it.

You can already add papers with the **+** button, read them, highlight and take notes. Maps, chat and written questions need a model.

## 3. Connect a model

Choose one.

**A hosted model (easiest).** In **Settings > Connections**, choose **Connect a provider**, paste an API key and pick the models to offer. Then choose one under **Settings > Models**. The provider charges you, and receives the text of the papers you use it on.

**A model on your own machine (free and private).** Install [Ollama](https://ollama.com/download) and pull a model your graphics card can hold. It must be able to read a whole paper, so give it room:

```sh
OLLAMA_CONTEXT_LENGTH=64000 ollama serve
ollama pull <model>
```

Then choose it under **Settings > Models**. The default, `qwen4:35b-a3b`, is a 37 GB download. Smaller models work but make weaker maps.

**A coding agent you already use.** Claude Code, Codex, Gemini CLI and others can answer questions: **Settings > Connections > Connect an agent**. They cannot build maps.

## 4. Optional extras

| To get                                    | Do this                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| Faster, cheaper checking of maps          | `make models` (250 MB)                                                      |
| Library search by meaning, not just words | `ollama pull qwen3-embedding:8b` (4.7 GB)                                   |
| Your Zotero library                       | **Settings > Zotero**                                                       |
| Reading aloud                             | **Settings > Voice** (121 MB)                                               |
| Dictation                                 | **Settings > Voice** (about 670 MB; uses up to 2 GB of memory while in use) |

## Day to day

```sh
make up && make serve    # start
make down                # stop the database and parser; your data stays
git pull && make install # update, then start again
```

**Your data** is in two places: the `data/` folder (PDFs, pictures, API keys) and the Docker volume `paprish_pgdata` (everything else). Back up both:

```sh
tar czf paprish-files.tgz data
docker compose exec -T postgres pg_dump -U paprish paprish > paprish.sql
```

To restore, unpack the files, run `make up`, and load the database before starting the app for the first time:

```sh
docker compose exec -T postgres psql -U paprish paprish < paprish.sql
```

`docker compose down -v` deletes the database.

## When something is wrong

**Settings > Status** shows which parts are running.

| Problem                               | Fix                                                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| The page cannot reach its server      | Is `make serve` still running? Is another program using port 8000 or 3000?                               |
| Library is down                       | `make up`, then wait a few seconds                                                                       |
| Port 5434 or 8070 is taken            | `cp .env.example .env`, then change the port and its URL together                                        |
| A map fails: the model did not answer | Check the model under **Settings > Models**. "Not answering" means it cannot be reached                  |
| Maps miss most of the paper           | The local model is cutting the text short; raise `OLLAMA_CONTEXT_LENGTH`                                 |
| Papers have no sections or figures    | The parser was down when they were added. Run `make up`, then delete the paper for good and add it again |
| Ollama runs on another computer       | Set `PAPRISH_LLM_PROVIDERS__LOCAL__BASE_URL` in `.env`                                                   |

To change the code, read [ARCHITECTURE.md](ARCHITECTURE.md).
