"""Copies a library from one database to another: `python -m paprish_api.copy_db <from-url> <to-url>`.

The source is brought up to date first, as the app would on start; the target must be empty.
"""

import argparse
import asyncio

from sqlalchemy import bindparam, func, insert, select, update

from paprish_api import db
from paprish_api.tables import metadata, papers

BATCH = 200


async def copy(source_url: str, target_url: str) -> dict[str, int]:
    """Rows copied by table."""
    source, target = await db.connect(source_url), await db.connect(target_url)
    counts: dict[str, int] = {}
    try:
        for table in metadata.sorted_tables:
            if await target.value(select(func.count()).select_from(table)):
                raise SystemExit(f"The target already has rows in {table.name}; copy into an empty database")
        async with source.engine.connect() as read, target.begin() as write:
            for table in metadata.sorted_tables:
                counts[table.name] = 0
                merged: list[dict[str, str]] = []
                rows = await read.stream(select(table))
                async for chunk in rows.mappings().partitions(BATCH):
                    batch = [dict(r) for r in chunk]
                    if table is papers:
                        # A paper can point at one copied after it, so the links go in once all are there.
                        merged += [{"pid": r["id"], "into": r["merged_into"]} for r in batch if r["merged_into"]]
                        batch = [{**r, "merged_into": None} for r in batch]
                    await write.execute(insert(table), batch)
                    counts[table.name] += len(batch)
                if merged:
                    link = update(papers).where(papers.c.id == bindparam("pid")).values(merged_into=bindparam("into"))
                    await write.execute(link, merged)
    finally:
        await source.close()
        await target.close()
    return counts


def cli() -> None:
    parser = argparse.ArgumentParser(description="Copy a Paprish library between databases.")
    parser.add_argument("source", help="e.g. postgresql://paprish:paprish@localhost:5434/paprish")
    parser.add_argument("target", help="e.g. sqlite+aiosqlite:////path/to/paprish.db")
    args = parser.parse_args()
    for name, n in asyncio.run(copy(args.source, args.target)).items():
        print(f"{name}: {n}")


if __name__ == "__main__":
    cli()
