# 033: Reading time and focus sessions in the status bar

Date: 15 December 2026. Status: built.

The status bar holds the reading tools of the paper on screen. It is always one 24 px line: what doesn't fit is hidden or opens in a popover above, and nothing wraps. `focus.spec.ts` checks the height in every state at four widths.

What counts as reading:

- The PDF is in view in a focused window, with a sign of the reader in the last two minutes. Reading aloud counts too.
- A page counts as read after 20 seconds. A pace is shown after three such pages.
- The references are left out of the time left.

Where it's kept:

- **Reading time:** the `reading_time` table, as seconds by paper, day and page. The day is the reader's own, sent by the browser.
- **The session and parked thoughts:** the browser's local storage. A session comes back paused after a reload, as time away is not focus.

How a session behaves:

- Reaching the goal never ends it. The bar says so, and the reader stops when they like.
- News about finished work waits until the end. Errors and undo still show at once.
- A break offers one question to recall, then up to three due cards, then nothing.

Settings, under Appearance, turns all of it off.

Left out: streaks, weekly goals and best hours, which turn reading into a score.
