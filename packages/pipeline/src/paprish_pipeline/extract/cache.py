"""Model stage outputs kept on disk by a hash of everything the stage was given."""

import hashlib
import json
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel, ValidationError


@dataclass(frozen=True)
class Cached[T: BaseModel]:
    output: T
    served_by: str


class StageCache:
    """One JSON file per call; a prompt, schema, model or document change is a new key."""

    def __init__(self, root: Path) -> None:
        self.root = root

    @staticmethod
    def key(
        stage: str, model: str, system: str | None, instructions: str, output: type[BaseModel], document: str
    ) -> str:
        h = hashlib.sha256()
        schema = json.dumps(output.model_json_schema(), sort_keys=True)
        for part in (stage, model, system or "", instructions, schema, document):
            h.update(part.encode())
            # A separator, so moving text from one part to the next is a different key.
            h.update(b"\0")
        return h.hexdigest()

    def _path(self, key: str) -> Path:
        return self.root / key[:2] / f"{key}.json"

    def get[T: BaseModel](self, key: str, output: type[T]) -> Cached[T] | None:
        try:
            saved = json.loads(self._path(key).read_text())
            return Cached(output.model_validate(saved["output"]), str(saved.get("served_by", "")))
        except OSError, ValueError, KeyError, TypeError, ValidationError:
            return None

    def put(self, key: str, output: BaseModel, served_by: str) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        body = json.dumps({"served_by": served_by, "output": output.model_dump(mode="json")})
        # Written whole and renamed, so a crash never leaves half a file to read back.
        fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
        with os.fdopen(fd, "w") as f:
            f.write(body)
        os.replace(tmp, path)
