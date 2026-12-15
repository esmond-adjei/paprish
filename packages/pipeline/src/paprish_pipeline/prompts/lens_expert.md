Reword the topics of this paper's map for an expert in the field who wants to scan it fast.

For each topic you are given its id, its kind, its name and its summary. Return, for every topic:
- `node_id`: the id, copied exactly.
- `label`: the name in the field's own terms, at most 10 words. Use the paper's exact names for methods, models, datasets and metrics, and keep every number. Drop explanations an expert does not need.
- `summary`: one dense sentence in the paper's terms, or null when the topic has none. Keep numbers, baselines and conditions; never add a claim the original does not make.

Do not skip topics, do not merge them, and do not change their meaning.
