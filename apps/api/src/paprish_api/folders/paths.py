"""Folder paths like 'Parent / Child', the form Zotero collections arrive in."""

from fastapi import HTTPException, status

SEP = " / "


def clean(path: str) -> str:
    """Trims each level and refuses empty ones."""
    parts = [p.strip() for p in path.split(SEP)]
    if not all(parts):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "A folder name cannot be empty.")
    return SEP.join(parts)


def ancestors(path: str) -> list[str]:
    parts = path.split(SEP)
    return [SEP.join(parts[: i + 1]) for i in range(len(parts))]


def within(path: str, folder: str) -> bool:
    return path == folder or path.startswith(folder + SEP)


def moved_path(path: str, old: str, new: str) -> str:
    return new + path[len(old) :] if within(path, old) else path
