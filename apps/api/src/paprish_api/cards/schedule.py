"""When a card comes back, and which to ask first."""

from datetime import date, timedelta

from papergraph import Card, CardMemory, Sureness

# Days until a card in each box is asked again.
WAIT = (0, 1, 3, 7, 21, 60)
DAILY = 5
PER_PAPER = 2


def after(box: int | None, sure: Sureness, correct: bool, day: date) -> tuple[int, date]:
    """A lucky guess climbs no higher than it was; a certain answer climbs two steps."""
    was = box or 0
    if not correct:
        return 0, day
    now = {"guess": max(was, 1), "think": was + 1, "certain": was + 2}[sure]
    now = min(now, len(WAIT) - 1)
    return now, day + timedelta(days=WAIT[now])


def stung(m: CardMemory | None) -> bool:
    """The reader was certain and wrong, which is what they most need to see again."""
    return m is not None and m.sure == "certain" and not m.correct


def in_order(cards: list[Card], day: date) -> list[Card]:
    """Due cards first: those that stung, then the least known; then new ones, a different kind each time."""
    due = [c for c in cards if c.memory and c.memory.due <= day]
    due.sort(key=lambda c: (not stung(c.memory), c.memory.box if c.memory else 0, c.memory.due if c.memory else day))
    later = sorted(
        (c for c in cards if c.memory and c.memory.due > day), key=lambda c: c.memory.due if c.memory else day
    )
    turns: dict[str, int] = {}
    fresh = []
    for c in cards:
        if c.memory is None:
            turns[c.kind] = turns.get(c.kind, 0) + 1
            fresh.append((turns[c.kind], c))
    fresh.sort(key=lambda t: t[0])
    return [*due, *(c for _, c in fresh), *later]


def daily(cards: list[Card], day: date, want: int) -> list[Card]:
    """A few cards mixed across papers; `cards` are every paper's, in any order."""
    picked: list[Card] = []
    by_paper: dict[str, int] = {}
    askable = [c for c in in_order(cards, day) if c.memory is None or c.memory.due <= day]
    for limit in (PER_PAPER, want):
        for c in askable:
            if len(picked) >= want:
                return picked
            if c not in picked and by_paper.get(c.paper.id, 0) < limit:
                picked.append(c)
                by_paper[c.paper.id] = by_paper.get(c.paper.id, 0) + 1
    return picked
