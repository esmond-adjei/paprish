"""The tables as they were before migrations, when schema.sql ran on every start."""

import sqlalchemy as sa
from alembic import op

from paprish_api.db import Json, Stamp, clock, now

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

LIST = sa.text("'[]'")


def stamp(name: str, *, clock_time: bool = False) -> sa.Column[object]:
    return sa.Column(name, Stamp, nullable=False, server_default=clock() if clock_time else now())


def paper(name: str = "paper_id", *, nullable: bool = True, primary_key: bool = False) -> sa.Column[object]:
    fk = sa.ForeignKey("papers.id", ondelete="CASCADE")
    return sa.Column(name, sa.Text, fk, nullable=nullable and not primary_key, primary_key=primary_key)


def upgrade() -> None:
    op.create_table(
        "papers",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("title", sa.Text, nullable=False),
        sa.Column("authors", Json, nullable=False, server_default=LIST),
        sa.Column("year", sa.Integer),
        sa.Column("venue", sa.Text),
        sa.Column("arxiv_id", sa.Text, unique=True),
        sa.Column("sha256", sa.Text, unique=True),
        sa.Column("source", sa.Text, nullable=False),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("error", sa.Text),
        sa.Column("page_count", sa.Integer),
        stamp("created_at"),
        stamp("updated_at"),
        sa.Column("zotero_key", sa.Text, unique=True),
        sa.Column("tags", Json, nullable=False, server_default=LIST),
        sa.Column("collections", Json, nullable=False, server_default=LIST),
        sa.Column("doi", sa.Text),
        sa.Column("abstract", sa.Text),
        sa.Column("kind", sa.Text),
        sa.Column("deleted_at", Stamp),
        sa.Column("merged_into", sa.Text, sa.ForeignKey("papers.id", ondelete="SET NULL")),
        sa.Column("merge", Json),
    )
    op.create_table(
        "documents",
        paper(primary_key=True),
        sa.Column("parser", sa.Text, nullable=False),
        sa.Column("doc", Json, nullable=False),
        stamp("created_at"),
    )
    op.create_table(
        "graphs",
        paper(nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("graph", Json, nullable=False),
        sa.Column("model", sa.Text),
        stamp("created_at"),
        sa.PrimaryKeyConstraint("paper_id", "version"),
    )
    op.create_table(
        "annotations",
        sa.Column("id", sa.Text, primary_key=True),
        paper(nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("page", sa.Integer, nullable=False),
        sa.Column("bboxes", Json, nullable=False, server_default=LIST),
        sa.Column("quote", sa.Text),
        sa.Column("color", sa.Text, nullable=False),
        sa.Column("comment", sa.Text, nullable=False, server_default=""),
        sa.Column("node_id", sa.Text),
        stamp("created_at"),
        stamp("updated_at"),
    )
    op.create_index("annotations_paper", "annotations", ["paper_id", "page"])
    op.create_table(
        "notes",
        sa.Column("id", sa.Text, primary_key=True),
        paper(),
        sa.Column("title", sa.Text, nullable=False, server_default=""),
        sa.Column("doc", Json, nullable=False),
        sa.Column("text", sa.Text, nullable=False, server_default=""),
        sa.Column("version", sa.Integer, nullable=False, server_default="1"),
        stamp("created_at"),
        stamp("updated_at"),
    )
    not_null = sa.text("paper_id is not null")
    op.create_index("notes_paper", "notes", ["paper_id"], unique=True, postgresql_where=not_null, sqlite_where=not_null)
    op.create_table(
        "map_edits",
        paper(nullable=False),
        sa.Column("node_id", sa.Text, nullable=False),
        sa.Column("body", Json, nullable=False),
        stamp("updated_at"),
        sa.PrimaryKeyConstraint("paper_id", "node_id"),
    )
    op.create_table(
        "lenses",
        paper(nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("body", Json, nullable=False),
        sa.PrimaryKeyConstraint("paper_id", "version", "kind"),
    )
    op.create_table(
        "library_threads",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("title", sa.Text, nullable=False),
        stamp("created_at"),
        stamp("updated_at"),
    )
    op.create_table(
        "library_answers",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("question", sa.Text, nullable=False),
        sa.Column("answer", Json, nullable=False),
        stamp("created_at"),
        sa.Column("thread_id", sa.Text, sa.ForeignKey("library_threads.id", ondelete="CASCADE")),
    )
    op.create_table(
        "view_states",
        paper(nullable=False),
        sa.Column("view", sa.Text, nullable=False),
        sa.Column("state", Json, nullable=False),
        stamp("updated_at"),
        sa.PrimaryKeyConstraint("paper_id", "view"),
    )
    op.create_table(
        "settings",
        sa.Column("key", sa.Text, primary_key=True),
        sa.Column("value", sa.Text, nullable=False),
    )
    op.create_table(
        "glossaries",
        paper(primary_key=True),
        sa.Column("glossary", Json, nullable=False),
        stamp("created_at"),
    )
    op.create_table(
        "chats",
        sa.Column("id", sa.Text, primary_key=True),
        paper(nullable=False),
        sa.Column("title", sa.Text, nullable=False),
        stamp("created_at", clock_time=True),
        stamp("updated_at", clock_time=True),
    )
    op.create_index("chats_paper", "chats", ["paper_id", "updated_at"])
    op.create_table(
        "chat_messages",
        sa.Column("id", sa.Text, primary_key=True),
        paper(nullable=False),
        sa.Column("role", sa.Text, nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("context", sa.Text),
        sa.Column("citations", Json, nullable=False, server_default=LIST),
        sa.Column("model", sa.Text),
        stamp("created_at", clock_time=True),
        sa.Column("thinking", sa.Text),
        sa.Column("study", sa.Text),
        sa.Column("cards", Json, nullable=False, server_default=LIST),
        sa.Column("figures", Json, nullable=False, server_default=LIST),
        sa.Column("chat_id", sa.Text, sa.ForeignKey("chats.id", ondelete="CASCADE")),
        sa.Column("status", sa.Text, nullable=False, server_default="done"),
    )
    op.create_index("chat_messages_paper", "chat_messages", ["paper_id", "created_at"])
    op.create_index("chat_messages_chat", "chat_messages", ["chat_id", "created_at"])
    op.create_table("folders", sa.Column("path", sa.Text, primary_key=True))
    op.create_table(
        "reading_time",
        paper(nullable=False),
        sa.Column("day", sa.Date, nullable=False),
        sa.Column("page", sa.Integer, nullable=False),
        sa.Column("seconds", sa.Integer, nullable=False),
        sa.PrimaryKeyConstraint("paper_id", "day", "page"),
    )
    op.create_index("reading_time_day", "reading_time", ["day"])
    op.create_table(
        "not_duplicates",
        paper("a", nullable=False),
        paper("b", nullable=False),
        sa.PrimaryKeyConstraint("a", "b"),
    )
    op.create_table(
        "cards",
        sa.Column("id", sa.Text, primary_key=True),
        paper(nullable=False),
        sa.Column("made_by", sa.Text, nullable=False),
        sa.Column("body", Json, nullable=False),
        sa.Column("removed", sa.Boolean, nullable=False, server_default=sa.false()),
        stamp("created_at", clock_time=True),
        sa.Column("archived", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("edited", sa.Boolean, nullable=False, server_default=sa.false()),
    )
    op.create_index("cards_paper", "cards", ["paper_id"])
    op.create_table(
        "card_decks",
        paper(primary_key=True),
        sa.Column("made_from", sa.Text),
        sa.Column("written", sa.Boolean, nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "card_answers",
        sa.Column("id", sa.BigInteger, sa.Identity(always=True), primary_key=True),
        sa.Column("card_id", sa.Text, sa.ForeignKey("cards.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date, nullable=False),
        sa.Column("sure", sa.Text, nullable=False),
        sa.Column("correct", sa.Boolean, nullable=False),
        sa.Column("daily", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("box", sa.Integer, nullable=False),
        sa.Column("due", sa.Date, nullable=False),
    )
    op.create_index("card_answers_card", "card_answers", ["card_id", sa.text("id desc")])
    daily = sa.text("daily")
    op.create_index("card_answers_day", "card_answers", ["day"], postgresql_where=daily, sqlite_where=daily)


def downgrade() -> None:
    raise NotImplementedError
