# 020: Tabs, outline and details on the paper page

Date: 12 December 2026. Status: built.

A round of changes Esmond asked for while using the paper page day to day.

## Tabs

- **Drawn like Zotero's:** the library is a pinned icon tab; paper tabs share the width up to a cap, the active one is raised, and close shows on hover or on the active tab.
- **Open tabs stay alive.** Up to five papers and the library stay mounted behind their tabs, so switching shows them exactly as they were, with no reload or flicker. Hidden pages use `content-visibility: hidden` and `inert`; dockview forces `visibility: visible` on its views, so `visibility` cannot hide them. Each paper has its own map store, and keyboard shortcuts listen only on the visible tab.

## Outline

- Opened from the map's view bar or with O, closed from its header. It can be resized by its edge, and the width is remembered.
- Nested topics are joined by thread lines; the path to the selected topic is drawn in the accent colour.

## Details

- **Opened on request, not on every click.** Selecting a topic only selects it. The button at the end of the view bar, or I, opens the drawer, which then follows the selection. Its open state is remembered. Esc closes it before clearing the selection. Opening it does not move the map.
- On a narrow map the drawer docks below. Its top edge drags, or takes the arrow keys, to change the height, which is remembered; a double click restores the default.
