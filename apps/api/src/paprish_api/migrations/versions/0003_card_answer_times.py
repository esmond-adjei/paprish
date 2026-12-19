"""Answers migrated by the first 0002 get times before any answer given since, in their old order."""

from datetime import timedelta

import sqlalchemy as sa
from alembic import op

from paprish_api.db import Stamp, now

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    answers = sa.table("card_answers", sa.column("id", sa.Text), sa.column("created_at", Stamp))
    conn = op.get_bind()
    rows = conn.execute(sa.select(answers.c.id, answers.c.created_at)).all()
    # Old identity ids are short numbers; new ids are 32 hex characters.
    old = sorted((r for r in rows if r.id.isascii() and r.id.isdigit() and len(r.id) < 20), key=lambda r: int(r.id))
    if not old:
        return
    ids = {r.id for r in old}
    anchor = min([conn.execute(sa.select(now())).scalar_one(), *(r.created_at for r in rows if r.id not in ids)])
    if max(r.created_at for r in old) < anchor:
        return
    stmt = answers.update().where(answers.c.id == sa.bindparam("key")).values(created_at=sa.bindparam("at"))
    conn.execute(stmt, [{"key": r.id, "at": anchor - timedelta(microseconds=len(old) - k)} for k, r in enumerate(old)])


def downgrade() -> None:
    raise NotImplementedError
