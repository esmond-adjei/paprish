"""The prompt texts, one Markdown file per stage."""

from importlib.resources import files


def prompt(name: str) -> str:
    return files(__package__).joinpath(f"{name}.md").read_text(encoding="utf-8")
