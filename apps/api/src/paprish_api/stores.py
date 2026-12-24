from dataclasses import dataclass
from pathlib import Path

from paprish_api.annotations.store import AnnotationStore
from paprish_api.cards.store import CardStore
from paprish_api.chat.library_store import LibraryAnswerStore
from paprish_api.chat.store import ChatStore
from paprish_api.db import Database
from paprish_api.folders.store import FolderStore
from paprish_api.maps.edits_store import EditStore
from paprish_api.maps.lens_store import LensStore
from paprish_api.maps.store import MapStore
from paprish_api.notes.store import NoteStore
from paprish_api.papers.duplicates_store import DuplicateStore
from paprish_api.papers.store import PaperStore
from paprish_api.reading.store import ReadingStore
from paprish_api.settings.connections import ConnectionStore
from paprish_api.settings.store import SettingStore


@dataclass(frozen=True)
class Stores:
    """Every table's access, over one database."""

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
    def open(cls, db: Database, data_dir: Path) -> Stores:
        return cls(
            PaperStore(db, data_dir),
            DuplicateStore(db),
            MapStore(db),
            EditStore(db),
            LensStore(db),
            FolderStore(db),
            AnnotationStore(db),
            NoteStore(db),
            ReadingStore(db),
            CardStore(db),
            ChatStore(db),
            LibraryAnswerStore(db),
            SettingStore(db),
            ConnectionStore(data_dir / "providers.json"),
        )
