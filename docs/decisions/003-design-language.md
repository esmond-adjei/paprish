# 003: Design language

Date: 11 December 2026. Status: decided.

The UI takes inspiration from OpenCode's branding (Anomaly). The source is the official guide at https://opencode.ai/brand, section "Making it look like OpenCode". Community DESIGN.md extractions disagree with it (cream canvas, Berkeley Mono), so the official page wins.

Taken from OpenCode:

- An 11-step neutral grey scale where each step has one job, in both themes.
- A single accent reserved for links, focus and selection.
- Inter for headings and body text. Mono is kept for code-like text: ids, keys, commands and paths.
- Square corners (since rounded slightly, see 026), hairline dividers, no gradients, generous grid spacing.
- Copy rules: statements, no colons in headings or buttons.

Kept as Paprish's own, so it reads as a sibling and not a copy:

- Accent stays cobalt `#1240e0` / `#7d97ff`, not OpenCode's link blue.
- Mono is IBM Plex Mono, not OpenMono. Plex has an editorial, document-like feel that suits papers.
- Source Serif 4 is added for verbatim quotes. Inter is the interface, serif is the paper itself. That separation supports the faithfulness promise.
- No shadows at all (OpenCode allows soft ones).
- Minimum text size stays 13 px (OpenCode allows 12).

Nothing of OpenCode's logo, wordmark or font files is used.
