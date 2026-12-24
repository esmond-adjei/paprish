"""The DocModel as the model reads it: headings and `[sNNNN]` sentences, byte-stable so providers can cache it."""

from dataclasses import dataclass, field

from papergraph import DocModel, Sentence

PART_CHAR_LIMIT = 14000


def render_document(doc: DocModel) -> str:
    lines = [f"TITLE: {doc.title or 'Untitled'}", ""]
    by_id = {s.id: s for s in doc.sentences}
    seen: set[str] = set()
    for section in doc.sections:
        heading = f"{section.n} {section.title}" if section.n else section.title
        lines.append(f"## {heading}")
        for sid in section.sentence_ids:
            s = by_id[sid]
            lines.append(f"[{s.id}] {s.text}")
            seen.add(sid)
        lines.append("")
    captions = [s for s in doc.sentences if s.id not in seen]
    if captions:
        lines.append("## Figure and table captions")
        lines.extend(f"[{s.id}] ({s.section}) {s.text}" for s in captions)
    return "\n".join(lines).strip() + "\n"


def render_figures(doc: DocModel) -> str:
    """The figures and tables the model can point at, as `[id] Label, page N: caption` lines."""
    if not doc.figures:
        return ""
    lines = ["", "## Figures and tables"]
    for f in doc.figures:
        caption = f": {f.caption.strip()}" if f.caption and f.caption.strip() else ""
        lines.append(f"[{f.id}] {f.label}, page {f.page}{caption}")
    return "\n".join(lines) + "\n"


@dataclass
class Part:
    name: str
    sentences: list[Sentence] = field(default_factory=list)

    @property
    def chars(self) -> int:
        return sum(len(s.text) for s in self.sentences)


def split_parts(doc: DocModel) -> list[Part]:
    """Groups sections by top-level number (3, 3.1 and 3.2 together) and splits groups that are too long."""
    by_id = {s.id: s for s in doc.sentences}
    parts: list[Part] = []
    keys: dict[str, Part] = {}
    in_sections: set[str] = set()
    above: str | None = None
    for section in doc.sections:
        top = section.n.split(".")[0] if section.n else section.title
        # An "A" under "II" and an "A" under "III" are different sections.
        if section.level > 1 and section.n and "." not in section.n:
            top = above or top
        elif section.level == 1 or section.n:
            above = top
        part = keys.get(top)
        if part is None:
            part = Part(name=f"{section.n} {section.title}" if section.n else section.title)
            keys[top] = part
            parts.append(part)
        for sid in section.sentence_ids:
            part.sentences.append(by_id[sid])
            in_sections.add(sid)
    captions = [s for s in doc.sentences if s.id not in in_sections]
    if captions:
        parts.append(Part(name="Figure and table captions", sentences=captions))

    out: list[Part] = []
    for part in parts:
        if not part.sentences:
            continue
        if part.chars <= PART_CHAR_LIMIT:
            out.append(part)
            continue
        chunk = Part(name=f"{part.name} (1)")
        for s in part.sentences:
            if chunk.sentences and chunk.chars + len(s.text) > PART_CHAR_LIMIT:
                out.append(chunk)
                chunk = Part(name=f"{part.name} ({len([p for p in out if p.name.startswith(part.name)]) + 1})")
            chunk.sentences.append(s)
        out.append(chunk)
    # Tiny parts (a two-sentence acknowledgement) are merged into their neighbour to save a model call.
    merged: list[Part] = []
    for part in out:
        if merged and part.chars < 600 and merged[-1].chars + part.chars <= PART_CHAR_LIMIT:
            merged[-1].name += f"; {part.name}"
            merged[-1].sentences.extend(part.sentences)
        else:
            merged.append(part)
    return merged
