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

**Type** has six named steps, from `text-caption` (13/18) to `text-display` (26/32), plus the `quote` and `eyebrow` utilities. The default size names are removed from the theme, so a size outside the scale has to be written out on purpose.

## Components

`components/ui` holds the controls every feature builds on:

- `Button` and `buttonClass`, and `IconButton`.
- `Tooltip` and `Kbd`.
- `TextField`, `SearchField` and `Checkbox`.
- `SegmentedControl`, `Toolbar` and `Section`.
- `Skeleton`, `Loading`, `Delayed`, `Spinner` and `Progress`.
- `Badge` and `EmptyState`.

Choices worth knowing:

- **Tooltips** are popovers in the top layer, placed with CSS anchor positioning. Dock panels clip anything absolutely positioned, and the top layer avoids that. Hover waits 500 ms, keyboard focus shows the tooltip at once, and Esc hides it.
- **The segmented control** is built on native radio buttons, so arrow keys and form semantics come free.
- **Checkboxes** are native inputs inside a label of at least 24 px, so the label is the target.
- **Status** always says itself in words. Colour is a second signal, never the only one.

## The design pages

`/design` is the living reference: every token with its live value and every component, with theme and density switches local to the page. `/design/library` and `/design/paper` are mockups built from the same components. They show where the screens are heading:

- **Library.** Three panes as in Zotero, with "Add papers" moved to a popover. Choosing papers brings up a selection toolbar, and a Show loading switch shows the skeletons.
- **Paper page.** One top bar, one header per pane carrying that pane's tools, an icon rail for the reader's side panels, and the Ask pane.

We use these pages instead of Storybook: they need nothing extra installed and run in the app itself.

## Guard rails

- **Contrast.** `globals.test.ts` checks every text role at 4.5:1 on every surface, icons and field edges at 3:1, labels on the primary button, and each status colour on the page and on its pale background, in both themes.
- **Type scale.** `styles.test.ts` keeps raw pixel text sizes out of `components/ui` and `app/design`. Elsewhere it caps them at today's 162, which may only go down as screens move onto the scale.
- **Browser checks.** `tests/e2e/design.spec.ts` checks that no target on the design pages is under 24 px in either density, that tooltips show and dismiss, and that previewing a theme leaves the saved theme alone.

## Not yet

The current screens do not use the system yet. Steps 2 to 4 of the plan move them over one screen at a time, and the existing `Menu`, `Dialog` and shared button strings are retired as they go. The density setting reaches the Settings page with that work.

## Why not

- **The W3C design tokens format, with a build step.** The CSS variables already hold the three tiers, and Paprish has one platform.
- **A component library such as Radix or shadcn.** The controls Paprish needs are few, and native elements cover most of their behaviour. A library would bring its own look to strip back to 003's flat style.
- **Storybook.** The `/design` pages do the job inside the app, with nothing extra to install or keep up to date.
