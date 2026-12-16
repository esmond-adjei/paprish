# UI overhaul: principles and plan

Date: 12 December 2026. Status: all six steps done in the app, see decision 018.

Esmond asked for a UI overhaul so Paprish stops feeling cluttered: accessible controls, pages that load well, features that are easy to use. Zotero was the suggested model. This page records what the current UI does, what the research says, the principles we will design by, and the order of work. The first step is a design system.

## Where we are

Measured on the dev server and in `apps/web/src` on 12 December 2026.

Keep:

- One grey scale with a job per step, one accent, dark mode designed rather than inverted (decision 003).
- Branch colours used only for the map's meaning (decision 007).
- Every icon button has an accessible name (0 unnamed on the library and paper pages), a visible focus ring, and reduced motion respected.
- The map is fully keyboard driven.

Fix:

- **No type scale.** Text sizes are written as raw pixels in components: ten different sizes, 13 px used 71 times, 14 px 54 times, 15 px 17 times. Ten uses are 11 or 12 px, below the 13 px floor decision 003 set.
- **No shared controls.** There are nine shared components, but no Button, Checkbox, Tabs, Input or Tooltip. Each feature styles its own buttons. Icon buttons come in 36, 32, 28, 20 and 16 px.
- **Small targets.** On the library page 26 of 66 controls are under 24 by 24 px, the WCAG 2.2 AA minimum. Examples: the 14 px row checkboxes, the 20 px folder toggles, and 21 px tall text links. On a paper page it is 12 of 49.
- **Stacked chrome.** A paper open in the reader shows four bars before any content: the top bar, a dock tab strip with one tab, the reader toolbar, and the sidebar tabs. That is about 130 px.
- **The rare action leads.** The library opens with the "Add a paper" form above the papers on every visit, although finding and opening a paper is the frequent job.
- **Boxes everywhere.** `border-line` appears 59 times. Most groups are separated by a hairline, where spacing or a background step would be quieter.
- **Loading is text.** Pages show "Opening your library" or "Opening the paper" with no shape of what is coming. Map progress is not shown in the table view.

## What we learned

**Zotero 7.** Three panes: collections, items, and an item pane. The item pane is a stack of collapsible sections with a side rail for jumping between them, and a header that stays when the sections are closed. Plugins add sections instead of new screens. There are two densities, Comfortable (the default, for new users) and Compact. Dark mode was designed for every part. Attachments preview in the pane without opening the reader. The reader opens papers in tabs, with a tab menu you can filter.

**Clutter.** Progressive disclosure (NN/g): show the primary options, put secondary ones one step away. The risk is hiding something experts use often, so frequent actions stay visible. Controls that act on a row or a selection appear on that row or selection, not in a global toolbar.

**Accessibility, WCAG 2.2 AA.**

- Targets are at least 24 by 24 CSS px (2.5.8).
- A focused control is never fully hidden behind sticky content (2.4.11).
- Text contrast is 4.5:1.
- Control boundaries and focus rings are 3:1 (1.4.11).

**Waiting.** Nielsen's limits are 0.1 s (feels instant), 1 s (flow kept), and 10 s (attention lost).

- Under about 1 s, show nothing. Delay any indicator a few hundred milliseconds so it never flashes.
- From 1 to 10 s, use a skeleton for content with a known layout and an inline spinner for an action.
- Past 10 s, show determinate progress. A map build qualifies, so name its stage.
- The perceived speed benefit of skeletons over spinners is contested. Pick by layout, not by belief.

**Tokens.** Design systems layer tokens in three tiers:

- Primitive: the raw scale.
- Semantic: the role, such as `surface` or `border-interactive`.
- Component: the button's height.

A theme then changes primitives without touching components. The W3C community group's token format reached a stable 2025.10 release. We do not need its tooling, because CSS variables in Tailwind's `@theme` hold the same tiers with no build step.

**Colour roles.** Radix gives each of its 12 steps one job:

- 1 and 2: app and subtle backgrounds.
- 3 to 5: element backgrounds at rest, on hover and when pressed or selected.
- 6 to 8: non-interactive borders, interactive borders, and strong borders and focus.
- 9 and 10: solid fills and their hover.
- 11 and 12: low and high contrast text.

Our 11 steps are close, but they lack a pressed or selected background and an interactive border distinct from a divider.

## Principles

1. **The paper is the content.** Chrome recedes. At most one bar per pane, and no bar for a choice that has one option.
2. **Frequent in view, rare one step away.** Opening, reading and asking stay visible. Adding papers, settings and exports move to a button, a menu or an empty state.
3. **One way to do a thing, one look for a control.** A button looks and behaves the same in the library, the reader, the map and the chat.
4. **Small actions are icons.** A small button is an icon button with a tooltip naming it and its shortcut. Text buttons start at the medium size.
5. **Every target 24 px or more.** 32 px in toolbars.
6. **Never leave the user guessing.** Nothing under 1 s, a skeleton or spinner after, and named progress for anything long. Local actions apply at once, and destructive ones offer undo instead of a confirm dialog.
7. **The normal state shows nothing.** A paper without a map has no badge; only what differs from normal is marked.
8. **No hints that restate the screen.** A line like "answers cite the page they come from" goes; the interface should make it plain.
9. **Space before lines.** Separate with spacing and a background step first, and use a hairline only when those are not enough.
10. **Calm colour.** Grey chrome. Cobalt for focus, selection and the one primary action in view. Branch hues only for map meaning. Red only for failure and deletion.
11. **Layers have depth.** Tooltips, menus, popovers and dialogs cast a soft shadow so they read as above the page. Nothing else does.
12. **Motion explains change.** Whatever appears or leaves fades and lifts, panes slide, and sections fold, in 120 to 200 ms. Reduced motion turns it off.
13. **The user arranges the space.** Panes resize, papers open in tabs as in Zotero, and the layout remembers.
14. **Density is a setting.** Comfortable by default, Compact for large libraries, as in Zotero.
15. **The keyboard is first class.** Every action is reachable without a mouse, and shortcuts are discoverable in tooltips and menus.

## Plan

### 1. Design system (built)

- **Tokens** in `globals.css`, in three tiers.
  - Colour roles mapped onto the grey scale, with the missing selected and interactive-border steps added.
  - A type scale of five or six named steps with 13 px as the floor.
  - A 4 px spacing scale.
  - Control heights of 24, 32 and 36 px.
  - Motion durations, layers (z-index), and a density switch that scales control height and row spacing.
- **Components** in `src/components/ui/`:
  - Button (primary, secondary, ghost, danger; three sizes) and IconButton with a built-in Tooltip and Kbd hint.
  - Input and SearchField, Checkbox with a full-cell hit area, and Tabs or SegmentedControl.
  - Menu and Dialog, the two that already exist, restyled to the tokens.
  - Toolbar, collapsible Section (Zotero's item pane), Skeleton, Progress, EmptyState, and Badge for status.
- **A `/design` page** in the app showing every token and component in both themes and both densities. It is the reference we review against, with no Storybook to maintain.
- **Guard rails in tests.**
  - The highlight contrast test grows to cover every text and border token pair.
  - The layer test rejects raw pixel text sizes and hand-rolled buttons outside `components/ui`.
- A decision record for the system.

### 2. Library (built)

- Three panes as in Zotero: folders, the table, and an item pane for the selected paper. The item pane holds sections for map status and progress, highlights, folders and details. An abstract section shows when the lookup or Zotero found one.
- "Add a paper" becomes an "Add papers" button in the tab bar that opens an arXiv field, PDF upload and Zotero import. Adding never leaves the library: the new paper is selected and opens from the item pane.
- Row actions appear on hover and focus. The paper icon turns into a checkbox under the pointer, and every row shows its checkbox once one is ticked. The map column shows only states that differ from normal.
- PDFs dropped on the library, or on a folder, appear at once and fill in their title and authors as the server reads them. Before the full read, the server looks up the arXiv id or DOI printed on the first page, on arXiv or Crossref, and fills in the title, authors, year, venue and abstract.
- All three panes resize, and their widths are kept.
- Several chosen papers can be mapped, moved or deleted together.

### 3. Paper page (built)

- Papers open in tabs beside a pinned Library tab, as in Zotero. The tab bar also carries the open tab's own actions, such as the view switch. Open tabs are kept across reloads.
- A dock group with a single panel shows no tab strip; the Panels menu moves and closes panels.
- Reader sidebar tabs become an icon rail beside a resizable panel that slides open and shut.
- A citation in the chat scrolls the PDF to its source and lights the passage for a moment. Built in the reader on 12 December 2026.

### 4. Map, details and chat (built)

- Topic details use Section and Badge; the map's zoom, views, outline, search and key use IconButton and a new ToggleButton. The 3D help moved into the 3D button's tooltip.
- The chat header, composer and suggestions use the shared components, and its hint lines are gone, as is the map's first-visit tip.
- Raw pixel text sizes are gone except for the two 11 px citation and key marks.

### 5. Loading and feedback (built)

- The library table, the paper page and the PDF show a skeleton after 400 ms, and nothing before.
- Notices at the foot of the window say when a map is ready or failed, unless that paper is on screen, with a button to open it.
- Deleting papers applies at once with an Undo notice; the server delete runs when the notice goes away or the page closes. Deleting a folder still asks first, because undoing it would mean restoring each paper's folders.

### 6. Verify

- An automated accessibility scan in the Playwright suite (`a11y.spec.ts`, axe-core, WCAG 2.2 AA, both themes), added 12 December 2026. It found the tab close button inside the tab list, a search button named differently from its text, an unlabelled Add papers popover, an empty results list, counts in the icon colour, and the outline covering the view bar beside the PDF, all fixed.
- A keyboard-only walk through the library, the paper page and Settings, done 12 December 2026. Every control is reached and shows a focus ring; the map canvas draws focus on the topic instead.
- A screenshot review in both themes and both densities, done 12 December 2026. It found a "Show more" under short abstracts, row actions scrolled out of the table, and mismatched Zotero rows, all fixed.

## Decided

Esmond agreed on 12 December 2026:

- **Identity.** Keep the look derived from OpenCode: mono headings (sans since December 2026; mono is now only for code, keys and ids), square corners (rounded slightly since decision 026), no shadows. Fix the system underneath it.
- **Item pane.** Add one to the library page.
- **Density.** Comfortable by default, with Compact in settings.

## Sources

- [Zotero 7: Zotero, redesigned](https://www.zotero.org/blog/zotero-7/)
- [Zotero forums: redesign beta feedback](https://forums.zotero.org/discussion/111074/)
- [W3C: What's new in WCAG 2.2](https://w3.org/WAI/standards-guidelines/wcag/new-in-22/)
- [WebAIM: WCAG 2.2 overview](https://webaim.org/standards/wcag/wcag22)
- [NN/g: Progressive disclosure](https://nngroup.com/articles/progressive-disclosure/)
- [NN/g: Skeleton screens](https://nngroup.com/articles/skeleton-screens/)
- [NN/g: Skeleton screens vs progress bars vs spinners](https://www.nngroup.com/videos/skeleton-screens-vs-progress-bars-vs-spinners/)
- [Response time thresholds, after Nielsen 1993](https://skill-wiki.github.io/atom/frontend-design/fact-duration-perception-thresholds)
- [Loading feedback by length of wait](https://builder.aws.com/content/3M2CqltW6KlyigfOOolCKaohj0D/stop-treating-a-spinner-as-a-default-design-loading-feedback-by-how-long-the-wait-is)
- [Design Tokens Format Module 2025.10](https://www.w3.org/community/reports/design-tokens/CG-FINAL-format-20251028/)
- [Radix Colors: understanding the scale](https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale)
