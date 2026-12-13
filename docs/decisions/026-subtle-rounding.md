# 026: Subtle rounding

Date: 13 December 2026. Status: built. Changes the square corners of 003.

Esmond asked for a little roundedness in the brand, subtle enough to stay professional, mostly on inputs and buttons, with the windows unchanged.

- **Four radii, set by the size of the thing**: 4 px for badges, key hints and logo stand-ins; 6 px for controls such as buttons, inputs, selects, toggles and tooltips; 8 px for surfaces that float or group controls, such as menus, popovers, notices, the question box, map overlays, settings cards and asked questions; 12 px for dialogs and the search palette.
- **A control inside a rounded group is one step smaller**, so the curves nest: a control inside an 8 px surface is 6 px.
- **Windows stay square**: dock windows, their title rows, the app tabs, panes, and the rows inside lists. Rounding full-width rows would make the page look like a stack of cards.
- **No other part of 003 changes**: hairline dividers, no gradients, the type and the colours stay.
- Raised one step the same day (from 2, 4, 6 and 8 px), as the first pass read as almost square.
- Classes are `rounded-xs`, `rounded-sm`, `rounded-md` and `rounded-lg`; Tailwind's other radii stay off, so no fifth size creeps in.
- **Field borders are as soft as the tab outline** (the `line` grey), as the darker 3:1 grey looked too bright around every input. The field's own fill, its placeholder and the cobalt focus outline mark it instead.
