# 007: Readable map first, XMind-style topics, panels on demand

Date: 11 December 2026. Status: decided. Amends 003 (colour) and parts of 006 (tiers, pivot, card look).

Esmond found the M1 interface hard to find a way around: the map opened as a field of small grey cards, the outline and inspector took a third of the width at all times, and nothing said where to start. He chose three directions, then asked for the nodes to feel like XMind.

## What he chose

| Question     | Choice                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| First screen | A readable map. Open on the main claim as a large topic with its branches around it, at full size, every word readable.        |
| Colour       | A muted colour per branch. Cobalt stays for selection, focus and links.                                                        |
| Panels       | On demand. The map gets the full width. Details slide in on select, the outline is a drawer, search lives on Ctrl K.           |
| Node look    | XMind's mind-map feel: a filled central topic, filled main topics, subtopics as text on a coloured line, tapered branch lines. |

## The map

- The gist is the centre, not the question. The question becomes one branch like the rest. The first screen is the paper's main claim and six branches.
- Every main topic starts closed, with a count of what is inside. Clicking a closed topic opens it, selects it and frames it with its children beside the details drawer. The count badge opens a branch without selecting it; the minus badge on an open, selected or hovered branch closes it. Double-click closes an open topic. Space does both from the keyboard.
- Roles by depth: the centre is a filled ink box (22 px text), main topics are boxes filled with their branch colour (16 px), subtopics are plain text on a 2 px branch-coloured underline (14 px). Every node is sized to its own measured text, up to 3 or 4 lines.
- Branch lines are tapered ribbons in the branch colour, thick at the centre and thinner further out, drawn as one triangle mesh.
- Layout is XMind's logic chart: children start a fixed gap from their parent's edge and stack tightly. Sides are balanced by full subtree size, so a branch never jumps across the centre when it opens.
- Arrow keys follow the map's shape: toward the centre is the parent, away is the child nearest in line, up and down are siblings.

## What left the canvas, and why

Nodes sized to their text cannot grow with zoom without overlapping, so the M1 near and close tiers (summary and quote inside the card) are gone. The summary and source quote are one hover away in the hover card and one click away in the details drawer, where they read better anyway. Two tiers remain: the map at zoom 0.42 and above, and an overview below it with screen-constant 13 px labels for the centre, main topics and anything of importance 0.8 or more, decluttered.

## Colour (amends 003)

003 said one accent and no second hue. The branch colours are a deliberate exception, limited to the map's structure: topic fills, branch lines, underlines, and small dots that match them in the outline, search, breadcrumbs and drawer. Text, panels and chrome stay grey. Selection is still the only use of cobalt, so the selected topic is never confused with a branch. Each fill gives its label at least 6:1 in both themes, and each line at least 3:1 against the page. Tokens live in `globals.css` as `--b-<branch>-line` and `--b-<branch>-fill`.

Rounded corners on canvas topics (14, 8 and 5 px) are also an exception to 003's square corners. The DOM stays square.

## Panels and chrome

- Top bar: outline toggle, wordmark, paper title and authors, a search field showing Ctrl K, a Key button, and the theme switch. The disabled view tabs, node count and zoom readout are gone until they do something.
- Details drawer, right, 400 px: opens with a selection, closes with its button or Esc. The source quote now comes straight after the summary.
- Outline drawer, left, 320 px: closed by default. When closed it stays in the accessibility tree (visually hidden), so screen reader users keep the mirrored tree from SPEC section 9.
- Search palette: Ctrl or Cmd K, or `/`. Every word must match; label hits rank above summary and quote hits. Enter flies to the result and opens its branch.
- Bottom left: breadcrumbs from the centre to the selection, and a one-time tip that remembers being dismissed. Bottom right: zoom in, zoom out, show the whole map.
- Key popover: what each branch colour and mark means, and the "show failed claims" toggle.
- Camera framing accounts for open drawers, so a target never lands behind one.

## Measured

Unit tests 38, end-to-end tests 15 in Chrome, all passing. The benchmark at 2,000 nodes and 5,098 edges holds 60 fps in all four scenarios, worst frame 16.8 ms, on the same Arrow Lake GPU as 006.
