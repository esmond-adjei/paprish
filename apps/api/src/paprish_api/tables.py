"""Every table, defined once for SQLite and Postgres."""

from datetime import datetime

from sqlalchemy import (
    Boolean,
    Column,
    Date,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    PrimaryKeyConstraint,
    Table,
    Text,
    false,
    text,
)

from paprish_api.db import Json, Stamp, clock, now, utcnow

metadata = MetaData()

_LIST = text("'[]'")


def _stamp(name: str, *, clock_time: bool = False) -> Column[datetime]:
    return Column(name, Stamp, nullable=False, default=utcnow, server_default=clock() if clock_time else now())


def _paper(name: str = "paper_id", *, nullable: bool = True, primary_key: bool = False) -> Column[str]:
    return Column(
        name,
        Text,
        ForeignKey("papers.id", ondelete="CASCADE"),
        nullable=nullable and not primary_key,
        primary_key=primary_key,
    )


papers = Table(
    "papers",
    metadata,
    Column("id", Text, primary_key=True),
    Column("title", Text, nullable=False),
    Column("authors", Json, nullable=False, server_default=_LIST),
    Column("year", Integer),
    Column("venue", Text),
    Column("arxiv_id", Text, unique=True),
    Column("sha256", Text, unique=True),
    Column("source", Text, nullable=False),
    Column("status", Text, nullable=False),
    Column("error", Text),
    Column("page_count", Integer),
    _stamp("created_at"),
    _stamp("updated_at"),
    Column("zotero_key", Text, unique=True),
    Column("tags", Json, nullable=False, server_default=_LIST),
    Column("collections", Json, nullable=False, server_default=_LIST),
    Column("doi", Text),
    Column("abstract", Text),
    Column("kind", Text),
    Column("deleted_at", Stamp),
    Column("merged_into", Text, ForeignKey("papers.id", ondelete="SET NULL")),
    # What the merge moved or changed, so restoring the paper can put it back.
    Column("merge", Json),
)

documents = Table(
    "documents",
    metadata,
    _paper(primary_key=True),
    Column("parser", Text, nullable=False),
    Column("doc", Json, nullable=False),
    _stamp("created_at"),
)

graphs = Table(
    "graphs",
    metadata,
    _paper(nullable=False),
    Column("version", Integer, nullable=False),
    Column("graph", Json, nullable=False),
    Column("model", Text),
    _stamp("created_at"),
    PrimaryKeyConstraint("paper_id", "version"),
)

annotations = Table(
    "annotations",
    metadata,
    Column("id", Text, primary_key=True),
    _paper(nullable=False),
    Column("kind", Text, nullable=False),
    Column("page", Integer, nullable=False),
    Column("bboxes", Json, nullable=False, server_default=_LIST),
    Column("quote", Text),
    Column("color", Text, nullable=False),
    Column("comment", Text, nullable=False, server_default=""),
    Column("node_id", Text),
    _stamp("created_at"),
    _stamp("updated_at"),
    Index("annotations_paper", "paper_id", "page"),
)

notes = Table(
    "notes",
    metadata,
    Column("id", Text, primary_key=True),
    _paper(),
    Column("title", Text, nullable=False, server_default=""),
    Column("doc", Json, nullable=False),
    Column("text", Text, nullable=False, server_default=""),
    Column("version", Integer, nullable=False, server_default="1"),
    _stamp("created_at"),
    _stamp("updated_at"),
)
Index(
    "notes_paper",
    notes.c.paper_id,
    unique=True,
    postgresql_where=notes.c.paper_id.isnot(None),
    sqlite_where=notes.c.paper_id.isnot(None),
)

map_edits = Table(
    "map_edits",
    metadata,
    _paper(nullable=False),
    Column("node_id", Text, nullable=False),
    Column("body", Json, nullable=False),
    _stamp("updated_at"),
    PrimaryKeyConstraint("paper_id", "node_id"),
)

lenses = Table(
    "lenses",
    metadata,
    _paper(nullable=False),
    Column("version", Integer, nullable=False),
    Column("kind", Text, nullable=False),
    Column("body", Json, nullable=False),
    PrimaryKeyConstraint("paper_id", "version", "kind"),
)

library_threads = Table(
    "library_threads",
    metadata,
    Column("id", Text, primary_key=True),
    Column("title", Text, nullable=False),
    _stamp("created_at"),
    _stamp("updated_at"),
)

library_answers = Table(
    "library_answers",
    metadata,
    Column("id", Text, primary_key=True),
    Column("question", Text, nullable=False),
    Column("answer", Json, nullable=False),
    _stamp("created_at"),
    Column("thread_id", Text, ForeignKey("library_threads.id", ondelete="CASCADE")),
)

view_states = Table(
    "view_states",
    metadata,
    _paper(nullable=False),
    Column("view", Text, nullable=False),
    Column("state", Json, nullable=False),
    _stamp("updated_at"),
    PrimaryKeyConstraint("paper_id", "view"),
)

settings = Table(
    "settings",
    metadata,
    Column("key", Text, primary_key=True),
    Column("value", Text, nullable=False),
)

glossaries = Table(
    "glossaries",
    metadata,
    _paper(primary_key=True),
    Column("glossary", Json, nullable=False),
    _stamp("created_at"),
)

chats = Table(
    "chats",
    metadata,
    Column("id", Text, primary_key=True),
    _paper(nullable=False),
    Column("title", Text, nullable=False),
    _stamp("created_at", clock_time=True),
    _stamp("updated_at", clock_time=True),
    Index("chats_paper", "paper_id", "updated_at"),
)

chat_messages = Table(
    "chat_messages",
    metadata,
    Column("id", Text, primary_key=True),
    _paper(nullable=False),
    Column("role", Text, nullable=False),
    Column("content", Text, nullable=False),
    Column("context", Text),
    Column("citations", Json, nullable=False, server_default=_LIST),
    Column("model", Text),
    _stamp("created_at", clock_time=True),
    Column("thinking", Text),
    Column("study", Text),
    Column("cards", Json, nullable=False, server_default=_LIST),
    Column("figures", Json, nullable=False, server_default=_LIST),
    Column("chat_id", Text, ForeignKey("chats.id", ondelete="CASCADE")),
    Column("status", Text, nullable=False, server_default="done"),
    Index("chat_messages_paper", "paper_id", "created_at"),
    Index("chat_messages_chat", "chat_id", "created_at"),
)

# Folders also come from papers.collections; this keeps empty ones.
folders = Table("folders", metadata, Column("path", Text, primary_key=True))

# Seconds the reader spent on each page, by their own calendar day.
reading_time = Table(
    "reading_time",
    metadata,
    _paper(nullable=False),
    Column("day", Date, nullable=False),
    Column("page", Integer, nullable=False),
    Column("seconds", Integer, nullable=False),
    PrimaryKeyConstraint("paper_id", "day", "page"),
    Index("reading_time_day", "day"),
)

# Pairs the reader said are different papers, smaller id first.
not_duplicates = Table(
    "not_duplicates",
    metadata,
    _paper("a", nullable=False),
    _paper("b", nullable=False),
    PrimaryKeyConstraint("a", "b"),
)

cards = Table(
    "cards",
    metadata,
    Column("id", Text, primary_key=True),
    _paper(nullable=False),
    Column("made_by", Text, nullable=False),
    Column("body", Json, nullable=False),
    # Kept once removed, so a card made from the map does not come back.
    Column("removed", Boolean, nullable=False, server_default=false()),
    _stamp("created_at", clock_time=True),
    Column("archived", Boolean, nullable=False, server_default=false()),
    # The reader's wording, which a new map does not replace.
    Column("edited", Boolean, nullable=False, server_default=false()),
    Index("cards_paper", "paper_id"),
)

# Which map and glossary a paper's free cards were made from, and whether a model has written it questions.
card_decks = Table(
    "card_decks",
    metadata,
    _paper(primary_key=True),
    Column("made_from", Text),
    Column("written", Boolean, nullable=False, server_default=false()),
)

card_answers = Table(
    "card_answers",
    metadata,
    Column("id", Text, primary_key=True),
    Column("card_id", Text, ForeignKey("cards.id", ondelete="CASCADE"), nullable=False),
    Column("day", Date, nullable=False),
    Column("sure", Text, nullable=False),
    Column("correct", Boolean, nullable=False),
    Column("daily", Boolean, nullable=False, server_default=false()),
    Column("box", Integer, nullable=False),
    Column("due", Date, nullable=False),
    _stamp("created_at", clock_time=True),
    Index("card_answers_card", "card_id", "created_at"),
)
Index(
    "card_answers_day",
    card_answers.c.day,
    postgresql_where=card_answers.c.daily,
    sqlite_where=card_answers.c.daily,
)
