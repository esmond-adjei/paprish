Reword the topics of this paper's map for a newcomer: a curious reader with no background in the field.

For each topic you are given its id, its kind, its name and its summary. Return, for every topic:
- `node_id`: the id, copied exactly.
- `label`: the name in plain words, at most 12 words. Keep it as specific as the original: say what this topic claims or does, not what field it belongs to. Keep numbers, names of datasets and named methods, and add a two- or three-word gloss when a named method would mean nothing to the reader, such as "BERT (a language model)".
- `summary`: the summary in one or two plain sentences, or null when the topic has none. Explain jargon in everyday words; a short comparison helps. Never add a claim the original does not make.

Do not skip topics, do not merge them, and do not change their meaning.
