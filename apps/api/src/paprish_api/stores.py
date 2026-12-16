from dataclasses import dataclass
from pathlib import Path

from paprish_api.annotations.store import AnnotationStore
from paprish_api.cards.store import CardStore
from paprish_api.chat.library_store import LibraryAnswerStore
from paprish_api.chat.store import ChatStore
from paprish_api.db import Pool
from paprish_api.folders.store import FolderStore
from paprish_api.maps.edits import EditStore
from paprish_api.maps.lens import LensStore
from paprish_api.maps.store import MapStore
from paprish_api.notes.store import NoteStore
from paprish_api.papers.duplicates_store import DuplicateStore
from paprish_api.papers.store import PaperStore
from paprish_api.reading.store import ReadingStore
from paprish_api.settings.connections import ConnectionStore
from paprish_api.settings.store import SettingStore


@dataclass(frozen=True)
class Stores:
    """Every table's access, over one pool."""

    papers: PaperStore
    duplicates: DuplicateStore
    maps: MapStore
    edits: EditStore
    lenses: LensStore
    folders: FolderStore
    annotations: AnnotationStore
    notes: NoteStore
    reading: ReadingStore
    cards: CardStore
    chat: ChatStore
    library_answers: LibraryAnswerStore
    settings: SettingStore
    connections: ConnectionStore

    @classmethod
    def open(cls, pool: Pool, data_dir: Path) -> Stores:
        return cls(
            PaperStore(pool, data_dir),
            DuplicateStore(pool),
            MapStore(pool),
            EditStore(pool),
            LensStore(pool),
            FolderStore(pool),
            AnnotationStore(pool),
            NoteStore(pool),
            ReadingStore(pool),
            CardStore(pool),
            ChatStore(pool),
            LibraryAnswerStore(pool),
            SettingStore(pool),
            ConnectionStore(data_dir / "providers.json"),
        )
