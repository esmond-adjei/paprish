"""Write the JSON Schemas that the web app generates its TypeScript types from."""

import argparse
import json
import sys
from pathlib import Path

from pydantic import BaseModel

from papergraph.docmodel import DocModel
from papergraph.library import LibraryContract
from papergraph.schema import PaperGraph, ViewState

DEFAULT_OUT = Path(__file__).resolve().parents[2]

SCHEMAS: dict[str, type[BaseModel]] = {
    "papergraph.schema.json": PaperGraph,
    "viewstate.schema.json": ViewState,
    "docmodel.schema.json": DocModel,
    "library.schema.json": LibraryContract,
}


def render(model: type[BaseModel]) -> str:
    return json.dumps(model.model_json_schema(), indent=2) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--check", action="store_true", help="fail if a committed schema is out of date")
    args = parser.parse_args(argv)

    stale = []
    for name, model in SCHEMAS.items():
        path: Path = args.out / name
        text = render(model)
        if args.check:
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                stale.append(name)
        else:
            path.write_text(text, encoding="utf-8")
    if stale:
        print(f"out of date: {', '.join(stale)}. Run `make gen`.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
