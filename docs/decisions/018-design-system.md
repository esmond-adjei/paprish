# 018: Design system

Date: 12 December 2026. Status: decided. Step 1 of `docs/design/ui-overhaul.md`.

Esmond asked for a design system, plus a mockup to show where the UI is heading. Decisions 003 and 007 set the look. This one sets the system that every screen is built from.

## Tokens, in three tiers

All tokens live in `apps/web/src/app/globals.css`.

- **Primitives.** These are the raw values: the grey scale `--g1` to `--g11`, the accent, the status colours (danger, success, warning, each with a pale background) and the branch hues.
  - Light values sit on `:root, [data-theme="light"]` and dark values on `[data-theme="dark"]`, so any element can re-theme what is inside it. The design pages use this to preview a theme without touching the app's setting.
  - A test checks that the system dark block and the chosen dark block stay identical.
- **Roles.** These are the names components use, set in `@theme inline`.
  - Surfaces: `page`, `surface`, `subtle`, `hover`, `pressed`, `selected`.
  - Text: `ink`, `emphasis`, `body`, `muted`, `icon`.
  - Lines: `line` for dividers, `line-strong` for pane outlines, and `edge` for field borders at 3:1.
  - Accent and status colours.
  - Custom CSS reads primitives rather than roles, because a role variable resolves at the root and would ignore a nested theme.
- **Sizes.** Control heights come in three steps: `control-sm` (24 px), `control` (32 px) and `control-lg` (36 px). There is also `row` and a `gutter`.
  - All of these follow `data-density`. Compact shrinks them, but never below 24 px.

**Depth and motion.** Overlays (tooltips, menus, popovers and dialogs) cast `--overlay-shadow`, a soft shadow that is stronger in dark mode. This amends 003's no-shadow rule for overlays only; panes and cards stay flat. `--motion-fast` (120 ms) and `--motion` (200 ms) with one easing curve time everything that appears or leaves:

- Overlays fade and lift through `@starting-style`, and transition `display` and `overlay` so the exit plays.
- Conditional elements use `usePresence`, which keeps them mounted for the exit, and `data-presence` styles.
- Panes slide by width, and sections fold by height through `interpolate-size`.
- Reduced motion turns all of it off.

**Scrollbars** are thin and take the grey scale in both themes.

**Type** has six named steps, from `text-caption` (13/18) to `text-display` (26/32), plus the `quote` and `eyebrow` utilities. The default size names are removed from the theme, so a size outside the scale has to be written out on purpose.

## Components

`components/ui` holds the controls every feature builds on:

- `Button` and `buttonClass` (medium and large only; small actions are `IconButton`s), and `IconButton`.
- `Tooltip` and `Kbd`.
- `TextField`, `SearchField` and `Checkbox`.
- `SegmentedControl`, `Toolbar` and `Section`.
- `Skeleton`, `Loading`, `Delayed`, `Spinner` and `Progress`.
- `Badge` and `EmptyState`.
- `Pane`, a side pane that slides open and resizes by drag or arrow keys, `Presence`, and `TabBar`.

Choices worth knowing:

- **Tooltips** are popovers in the top layer, placed with CSS anchor positioning. Dock panels clip anything absolutely positioned, and the top layer avoids that. Hover waits 500 ms, keyboard focus shows the tooltip at once, and Esc hides it.
- **The segmented control** is built on native radio buttons, so arrow keys and form semantics come free.
- **Checkboxes** are native inputs inside a label of at least 24 px, so the label is the target.
- **Status** always says itself in words. Colour is a second signal, never the only one. The normal state, such as a paper with no map, shows nothing.
- **Tabs** follow Zotero. The Library tab is pinned, and papers open beside it. Arrow keys move between tabs, Delete or Ctrl W closes one, and so does a middle click.
- **Resizing** works from the keyboard too. The edge is a focusable separator that arrow keys, Home and End move.

## The design pages

`/design` is the living reference: every token with its live value and every component, with theme and density switches local to the page. `/design/library` and `/design/paper` are mockups built from the same components. They show where the screens are heading:

Both mockups share one frame: a tab bar with the pinned Library tab, papers open beside it, and the open tab's own actions on the right.

- **Library.** Three resizable panes as in Zotero, with "Add papers" moved to a popover. The paper icon becomes a checkbox under the pointer, and ticking one brings up icon actions for the chosen papers. Dropped PDFs appear at once and fill in their details. A Show loading switch shows the skeletons.
- **Paper page.** One header per pane carrying that pane's tools, an icon rail for the reader's side panels, and the Ask pane. A citation in an answer scrolls to its source and lights it for a moment.

We use these pages instead of Storybook: they need nothing extra installed and run in the app itself.

## Guard rails

- **Contrast.** `globals.test.ts` checks every text role at 4.5:1 on every surface, icons and field edges at 3:1, labels on the primary button, and each status colour on the page and on its pale background, in both themes.
- **Type scale.** `styles.test.ts` keeps raw pixel text sizes out of `components/ui` and `app/design`. Elsewhere it caps them at 2, down from 162 before the app moved over: the 11 px citation mark in answers and the badge in the map key. The cap may only go down.
- **Browser checks.** `tests/e2e/design.spec.ts` checks:
  - No target on the design pages is under 24 px in either density.
  - Tooltips show and dismiss.
  - Previewing a theme leaves the saved theme alone.
  - Picking papers, dropping PDFs, tabs, the citation light and keyboard resizing all work.
- **Accessibility scan.** `tests/e2e/a11y.spec.ts` runs axe-core against WCAG 2.2 AA on every screen, its open panels and the design catalogue, in both themes.

## In the app

- **Frame.** The app's routes sit in an `(app)` group whose layout draws the tab bar: the pinned Library tab, a tab per open paper (kept across reloads) and the open tab's own actions, which pages place there through `TabActions`. `/design` and `/demo` stay outside the frame.
- **Library.** Built as the mockup shows, with three resizable panes, the item pane, picking, actions on several papers, and dropped PDFs that appear at once. Adding a paper keeps you in the library and selects it.
- **Paper page.** Its tools moved into the tab bar. A dock group with one panel hides its tab strip. The reader's side panel is an icon rail beside a resizable panel.
- **Map and chat.** Map controls, topic details, the chat and Settings use the ui components. `ToggleButton` covers the labelled on and off buttons of the view bar.
- **Feedback.** `Notices` at the foot of the frame carry undo for deleted papers and word of maps that finished elsewhere. Loading shows `Skeleton` inside `Delayed`.
- **Shared parts.** `Menu` and `Dialog` are built on the ui components, and the old `button`, `primaryButton` and `iconButton` strings are gone.

## Not yet

Deleting a folder still asks first instead of offering undo. The demo page still uses its own top bar.

## Why not

- **The W3C design tokens format, with a build step.** The CSS variables already hold the three tiers, and Paprish has one platform.
- **A component library such as Radix or shadcn.** The controls Paprish needs are few, and native elements cover most of their behaviour. A library would bring its own look to strip back to 003's flat style.
- **Storybook.** The `/design` pages do the job inside the app, with nothing extra to install or keep up to date.
