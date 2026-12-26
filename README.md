<div align="center">

<img src="apps/web/src/app/icon.svg" width="72" alt="">

# Paprish

**Read research papers as maps.**<br>
Click a point to see the sentence it came from.

[**Download for Windows, macOS and Linux**](https://paprish.esmondadjei.com/#download) · [Run from source](docs/SETUP.md) · [Architecture](docs/ARCHITECTURE.md)

<img src="docs/images/map-to-source.gif" width="900" alt="Opening a branch of a paper's map, then clicking a result: the PDF scrolls to the sentence behind it">

</div>

Read a paper, see its argument as a map, ask questions about it, and check each answer against the sentences it cites. Review what you read with questions set from the paper.

Paprish runs on your own computer. Choose the model: one on your machine, a hosted one, or a coding agent you already use.

<table>
<tr>
<td width="50%"><img src="docs/images/chat.webp" alt="An answer beside the PDF, with its first citation highlighted on the page"><br><b>Ask about the paper.</b> Answers cite sentences. Click a number to see the sentence in the PDF.</td>
<td width="50%"><img src="docs/images/argument.webp" alt="Methods, evidence and claims joined by arrows to the paper's thesis"><br><b>See the argument.</b> Switch between five views, from mind map to citations, in 2D or 3D.</td>
</tr>
<tr>
<td><img src="docs/images/cards.webp" alt="A question whose answer has been filled into the paper's own sentence"><br><b>Review it.</b> Answer questions set from the paper, repeated at longer intervals as you get them right.</td>
<td><img src="docs/images/library.webp" alt="A library of papers with a chat that compares two of them"><br><b>Ask across the library.</b> Compare papers, find new ones and file them. Changes are made only after you apply them.</td>
</tr>
</table>

**Also:** highlight and take notes, import from Zotero, sort papers into folders, time your reading, listen to papers, and dictate instead of typing.

## Start

[Download the app](https://paprish.esmondadjei.com/#download), or run it from source. For that you need [Docker, uv, Node.js and pnpm](docs/SETUP.md#1-install-the-tools).

```sh
make install && make up && make serve
```

Then open http://localhost:3000. Reading works without a model. For maps and chat, [connect one](docs/SETUP.md#3-connect-a-model).

## Find your way around

1. **Add a paper** with the **+** button: an arXiv link or a PDF. It opens in seconds.
2. **Build its map.** This takes a few minutes. Keep reading while it builds.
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

- **Papers are stored on your computer.** Their text is sent only to the models and agents you connect. There is no login, so keep Paprish on your own machine.
- **Maps can be wrong.** Points the paper only weakly supports are marked, but the check can miss some. Read the source sentence before relying on a point.

## License

[MIT](LICENSE)
