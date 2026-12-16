# Set up Paprish

You'll run Paprish on your own computer and open it in your browser. It's made for one person and has no login, so keep it on your machine and don't put it on the internet.

## 1. Install the tools

| Tool                                                          | Version             |
| ------------------------------------------------------------- | ------------------- |
| [Docker](https://docs.docker.com/get-docker/)                 | any recent, running |
| [uv](https://docs.astral.sh/uv/getting-started/installation/) | any recent          |
| [Node.js](https://nodejs.org/)                                | 24                  |
| [pnpm](https://pnpm.io/installation)                          | 10                  |
| Git and Make                                                  | any                 |

You don't need to install Python; uv fetches it for you. Plan for 8 GB of memory and about 5 GB of disk. On Windows, do everything inside [WSL 2](https://learn.microsoft.com/windows/wsl/install).

## 2. Start it

```sh
git clone https://github.com/esmond-adjei/paprish.git
cd paprish
make install    # Python and JavaScript packages
make up         # database and PDF parser; the first run fetches about 2.4 GB
make serve      # builds the app, then runs it
```

Open http://localhost:3000. Press Ctrl+C when you want to stop.

You can already add papers with the **+** button, read them, highlight and take notes. For maps, chat and questions, you need a model.

## 3. Connect a model

Pick whichever suits you. You can change it later.

**A hosted model (easiest).** In **Settings > Connections**, choose **Connect a provider**, paste your API key and pick the models you want. Then choose one under **Settings > Models**. You pay the provider for what you use, and it receives the text of the papers you use it on.

**A model on your own machine (free and private).** Install [Ollama](https://ollama.com/download) and pull a model your graphics card can hold. It has to read a whole paper at once, so give it room:

```sh
OLLAMA_CONTEXT_LENGTH=64000 ollama serve
ollama pull <model>
```

Then choose it under **Settings > Models**. The default, `qwen4:35b-a3b`, is a 37 GB download. You can use a smaller model, but expect weaker maps.

**A coding agent you already use.** Claude Code, Codex, Gemini CLI and others can answer your questions. Connect yours under **Settings > Connections > Connect an agent**. For maps, you still need a model.

## 4. Optional extras

| To                                             | Do this                                                                     |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| Check your maps faster, at less cost           | `make models` (250 MB)                                                      |
| Search your library by meaning, not just words | `ollama pull qwen3-embedding:8b` (4.7 GB)                                   |
| Bring in your Zotero papers                    | **Settings > Zotero**                                                       |
| Listen to your papers                          | **Settings > Voice** (121 MB)                                               |
| Speak instead of typing                        | **Settings > Voice** (about 670 MB; uses up to 2 GB of memory while in use) |

## Day to day

```sh
make up && make serve    # start
make down                # stop the database and parser; your data stays
git pull && make install # update, then start again
```

**Your data** lives in two places: the `data/` folder (PDFs, pictures, API keys) and the Docker volume `paprish_pgdata` (everything else). To keep it safe, back up both:

```sh
tar czf paprish-files.tgz data
docker compose exec -T postgres pg_dump -U paprish paprish > paprish.sql
```

To get it back, unpack the files, run `make up`, and load the database before starting the app for the first time:

```sh
docker compose exec -T postgres psql -U paprish paprish < paprish.sql
```

Be careful with `docker compose down -v`: it deletes your database.

## When something is wrong

Start with **Settings > Status**, where you can see which parts are running.

| What you see                            | What to do                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| "Can't reach Paprish on your computer"  | Is `make serve` still running? Is another program using port 8000 or 3000?                              |
| Library is down                         | `make up`, then wait a few seconds                                                                      |
| Port 5434 or 8070 is taken              | `cp .env.example .env`, then change the port and its URL together                                       |
| A map fails: the model didn't answer    | Check the model under **Settings > Models**. "Not answering" means it can't be reached                  |
| Your maps miss most of the paper        | Your model is cutting the text short; raise `OLLAMA_CONTEXT_LENGTH`                                     |
| Your papers have no sections or figures | The parser was down when you added them. Run `make up`, then delete the paper for good and add it again |
| Your Ollama runs on another computer    | Set `PAPRISH_LLM_PROVIDERS__LOCAL__BASE_URL` in `.env`                                                  |

Want to change the code? Read [ARCHITECTURE.md](ARCHITECTURE.md).
