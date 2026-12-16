"""Cards that test the reader: free ones from the map and terms, and ones a model writes and the paper checks."""

from paprish_pipeline.cards.defend import judge
from paprish_pipeline.cards.figures import pictures
from paprish_pipeline.cards.free import link_cards, term_cards
from paprish_pipeline.cards.write import write_cards

__all__ = ["judge", "link_cards", "pictures", "term_cards", "write_cards"]
