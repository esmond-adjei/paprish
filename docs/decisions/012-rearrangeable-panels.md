# 012: Rearrangeable panels

The presets and the Panels menu are replaced by the window bar of [decision 035](035-window-bar.md).

Date: 12 December 2026. Status: built.

Esmond asked to be able to reposition the windows of the paper page. Settled before the chat assistant, so chat can arrive as one more panel.

## Choice

The paper page is a dock, built on dockview (`dockview-react`, MIT, React 19). Its panels are the map, the PDF, topic details and the outline.

- Drag a panel's tab onto the edge of another panel to place it there, or onto its tabs to join them as tabs. Every divider resizes.
- Map, Both and PDF stay as one-click presets in the top bar. They keep panels that are already open, so the map and the PDF are not reloaded. A custom arrangement shows no preset as pressed.
- The Panels menu shows or hides each panel and moves it to the left, right, top or bottom of the page, so every move works from the keyboard as well as by dragging. It also has Reset layout.
- Topic details and the outline can stay inside the map, as before, or open as their own panels; the map then stops drawing its own drawer for them.

## Choices for the open questions

- **Docked panels only.** No free-floating panels or separate browser windows for now (`disableFloatingGroups`). dockview supports popout windows, so a second monitor can come later.
- **One arrangement for every paper**, saved in the browser (`paprish.dock.v1`). It replaces the old layout and divider settings.

## Details

- Panels use dockview's `always` renderer, so a panel moved or hidden behind a tab keeps its state: the WebGL map and the pdf.js viewer are not rebuilt.
- dockview's panel containers set `transform` and `contain: layout paint`, which trap anything `position: fixed` inside them. Popups that float over the page (reader cards, the map's hover card, search) render into `document.body` through `OnTop`.
- The dock is themed from the app's own colour tokens (`.dockview-theme-paprish` in `globals.css`), so it follows light, sepia and dark.
- Moving a panel from the menu takes it out and puts it back, which reloads that one panel; dragging does not.
