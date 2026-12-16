# 021: Asking across the library

Date: 12 December 2026. Status: built.

The chat (decision 013) sees one paper. This answers questions across the whole library, such as "which of my papers use diffusion for control?".

## What it does

- **Ask the library**, a button beside the list and table switch, opens a panel where paper details usually show. The answer streams in, cites sentences as numbers like the paper chat, and lists the papers it drew on. A citation opens its paper's tab with the sentence in view.
- **Passages first, then the model.** Code finds the best-matching sentences across every read paper with BM25 keyword scoring, adds each one's neighbours for context, and keeps at most eight papers. Only those passages go to the model, grouped under numbered papers, so the request fits a local model's context.
- **Citations are checked by code**, as in the paper chat. The model writes `[2:s0042]` (paper 2, sentence 42); code rewrites each as `[paper_id:s0042]`, drops any it was not given, and copies the quote and its position from the document.
- **The model is told the passages are partial**, so when they do not answer it says so rather than guessing what the rest of a paper says.

## Choices

- **Keyword search, not embeddings.** It needs no embedding model, no index to keep up to date, and is instant for a library of tens of papers. It misses synonyms: a question about "speed" does not find a paper that only says "latency". Embeddings can come later if that bites.
- **The chat stage's model**, the one chosen in Settings, so it costs nothing on a local model.

## Update, 2026-12-14

- **Meaning as well as keywords.** Each paper's sentences are embedded once with `qwen3-embedding:8b` (1024 dimensions, kept in `data/embeddings/`). A question's nearest sentences, above a 0.4 cosine floor, are fused with the BM25 ranking by reciprocal rank. With no vectors or no embedding server, questions fall back to keywords alone.

## The library assistant, 2026-12-15

- **The model looks things up itself**, with tools for listing papers, searching passages, reading a paper's overview and finding new papers on arXiv and OpenAlex. It takes up to eight steps, and each shows as one quiet line. A model without tool calls still answers once, from the passages above.
- **It proposes and never acts.** Moving, tagging or adding papers waits on a card for the reader's click, and a batch can be undone. A model, a local one included, cannot change the library on its own.
- **A citation survives only if a tool showed the model that sentence.**
- **Answers are kept in conversations**, as in the paper chat.
