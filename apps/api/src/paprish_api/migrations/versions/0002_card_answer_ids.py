"""Card answers get text ids, like every other table, and are ordered by when they were given."""

import sqlalchemy as sa
from alembic import op

from paprish_api.db import Stamp, clock

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        # SQLite libraries start at this release, so the table is still empty.
        op.drop_table("card_answers")
        op.create_table(
            "card_answers",
            sa.Column("id", sa.Text, primary_key=True),
            sa.Column("card_id", sa.Text, sa.ForeignKey("cards.id", ondelete="CASCADE"), nullable=False),
            sa.Column("day", sa.Date, nullable=False),
            sa.Column("sure", sa.Text, nullable=False),
            sa.Column("correct", sa.Boolean, nullable=False),
            sa.Column("daily", sa.Boolean, nullable=False, server_default=sa.false()),
            sa.Column("box", sa.Integer, nullable=False),
            sa.Column("due", sa.Date, nullable=False),
            sa.Column("created_at", Stamp, nullable=False, server_default=clock()),
        )
        daily = sa.text("daily")
        op.create_index("card_answers_day", "card_answers", ["day"], sqlite_where=daily)
    else:
        op.add_column("card_answers", sa.Column("created_at", Stamp))
        # Old answers keep their order and sit before any given later; `day` can be ahead of the server clock.
        op.execute(
            "update card_answers set created_at = now()"
            " - ((select max(id) from card_answers) - id + 1) * interval '1 microsecond'"
        )
        op.execute("alter table card_answers alter column created_at set not null")
        op.execute("alter table card_answers alter column created_at set default clock_timestamp()")
        op.execute("alter table card_answers alter column id drop identity")
        op.execute("alter table card_answers alter column id type text using id::text")
        op.drop_index("card_answers_card", "card_answers")
    op.create_index("card_answers_card", "card_answers", ["card_id", "created_at"])


def downgrade() -> None:
    raise NotImplementedError
