"""Keeps the packages layered: schema, then llm, then pipeline, then the API, whose domains meet only in main."""

import ast
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
PACKAGES = {
    "papergraph": ROOT / "packages/schema/src/papergraph",
    "paprish_llm": ROOT / "packages/llm/src/paprish_llm",
    "paprish_pipeline": ROOT / "packages/pipeline/src/paprish_pipeline",
    "paprish_speech": ROOT / "packages/speech/src/paprish_speech",
    "paprish_api": ROOT / "apps/api/src/paprish_api",
}
ALLOWED = {
    "papergraph": set(),
    "paprish_llm": set(),
    "paprish_pipeline": {"papergraph", "paprish_llm"},
    "paprish_speech": set(),
    "paprish_api": {"papergraph", "paprish_llm", "paprish_pipeline", "paprish_speech"},
}


def imports(path: Path) -> set[str]:
    found: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            found.update(a.name for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            found.add(node.module)
            found.update(f"{node.module}.{a.name}" for a in node.names)
    return found


def modules(package: str) -> list[tuple[str, set[str]]]:
    root = PACKAGES[package]
    return [(str(p.relative_to(root)), imports(p)) for p in sorted(root.rglob("*.py"))]


@pytest.mark.parametrize("package", list(PACKAGES))
def test_packages_import_only_the_layers_below(package: str) -> None:
    ours = set(PACKAGES)
    for name, found in modules(package):
        reached = {m.split(".")[0] for m in found} & ours - {package}
        assert reached <= ALLOWED[package], f"{package}/{name} imports {sorted(reached - ALLOWED[package])}"


def test_only_main_includes_routers() -> None:
    for name, found in modules("paprish_api"):
        if name != "main.py":
            routers = {m for m in found if m.endswith(".router") or ".router." in m}
            assert not routers, f"paprish_api/{name} imports {sorted(routers)}"


def test_only_stores_and_the_merge_reach_the_tables() -> None:
    beside = {"papers/merge.py", "copy_db.py", "migrations/env.py"}
    for name, found in modules("paprish_api"):
        if "paprish_api.tables" in found and name not in beside:
            assert name.endswith("store.py"), f"paprish_api/{name} imports the tables"


def test_stores_only_touch_the_database() -> None:
    for name, found in modules("paprish_api"):
        if name.endswith("store.py"):
            ours = {m for m in found if m.startswith("paprish_")}
            assert all(
                m.startswith(("paprish_api.db", "paprish_api.tables", "paprish_api.folders.paths")) for m in ours
            ), (name, ours)
