<div align="center">

<img src="apps/web/src/app/icon.svg" width="72" alt="">

# Paprish

**Read research papers as maps you can check.**<br>
Click any point to see the sentence it came from.

[Set it up](docs/SETUP.md) · [How it works inside](docs/ARCHITECTURE.md) · [Decisions](docs/decisions)

<img src="docs/images/map-to-source.gif" width="900" alt="Opening a branch of a paper's map, then clicking a result: the PDF scrolls to the sentence behind it">

</div>

You read a paper, and a month later most of it is gone. Paprish is for keeping it. You see the paper's argument laid out, ask it questions, and go back to the exact sentence whenever you doubt an answer.

It runs on your own computer. You choose the model: one on your machine, a hosted one, or the coding agent you already use.

<table>
<tr>
<td width="50%"><img src="docs/images/chat.webp" alt="An answer beside the PDF, with its first citation highlighted on the page"><br><b>Ask the paper.</b> You get answers that cite sentences. Click a number to see its place in the PDF.</td>
<td width="50%"><img src="docs/images/argument.webp" alt="Methods, evidence and claims joined by arrows to the paper's thesis"><br><b>See the argument.</b> Look at one paper five ways, from mind map to citations, in 2D or 3D.</td>
</tr>
<tr>
<td><img src="docs/images/cards.webp" alt="A question whose answer has been filled into the paper's own sentence"><br><b>Remember it.</b> You're asked questions from the paper, just before you would forget the answers.</td>
<td><img src="docs/images/library.webp" alt="A library of papers with a chat that compares two of them"><br><b>Ask the library.</b> Compare your papers, find new ones and file them. Nothing moves until you say so.</td>
</tr>
</table>

**You can also** highlight and keep a notebook for each paper, bring in your Zotero library, sort papers into folders, time your reading, listen to a paper, and speak instead of typing.

## Start

You need [Docker, uv, Node.js and pnpm](docs/SETUP.md#1-install-the-tools).

```sh
make install && make up && make serve
```

Then open http://localhost:3000. You can start reading right away. For maps and chat, [connect a model](docs/SETUP.md#3-connect-a-model).

## Find your way around

1. **Add a paper** with the **+** button: an arXiv link or a PDF. You can read it in seconds.
2. **Build its map** when you want one. A map takes a few minutes, and you can read while it builds.
3. **Arrange the windows** from the bar at the top: click one to fill the page, or drag it beside another.

<details>
<summary><b>Keys for the map</b></summary>

| Do this                    | To                                         |
| -------------------------- | ------------------------------------------ |
| Click a topic              | select it, and open it if it is closed     |
| Double-click an open topic | close it                                   |
| Drag, scroll, pinch        | move around and zoom                       |
| `1` to `5`, `D`            | switch views, tilt into 3D                 |
| `Ctrl K` or `/`            | search titles, summaries and source quotes |
| Arrow keys, `Space`        | move between topics, open or close one     |
| `Tab`, `Enter`             | walk topics by importance, read details    |
| `Esc`                      | close search, then clear the selection     |

</details>

## Good to know

- **Your papers stay with you.** Only the models and agents you connect see their text. There is no login, so anyone who can reach your Paprish can use it. Keep it on your own machine.
- **Maps can be wrong.** Points the paper only weakly supports are marked, but the check can miss some. When something matters, click through and read the sentence yourself.

## License

[MIT](LICENSE)
