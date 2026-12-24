import pytest

from paprish_pipeline import chat
from paprish_pipeline.extract.render import render_figures
from paprish_pipeline.testing import small_doc


def test_figures_the_answer_points_to_are_copied_from_the_paper() -> None:
    doc = small_doc()
    out = chat.figures("See [fig_0], and [fig_0] again, not [fig9].", doc)
    assert [(f.id, f.label, f.caption, f.page) for f in out] == [("fig_0", "Figure 1", "Time against input size.", 2)]
    assert out[0].bboxes


def test_clean_keeps_known_figure_ids_and_drops_the_rest_inside_and_outside_the_paper() -> None:
    doc = small_doc()
    text = "As [fig_0] shows [s0005]. Unknown [fig9].\n\nBeyond the paper: also [fig_0] [s0006]."
    assert chat.clean(text, doc) == "As [fig_0] shows [s0005]. Unknown.\n\nBeyond the paper: also."


@pytest.mark.parametrize(
    ("written", "kept"),
    [
        ("[s0001, s0002; S0003]", "[s0001][s0002][s0003]"),
        ("[s0001-s0003]", "[s0001][s0002][s0003]"),
        ("[s0001 \u2013 s0002, s0005]", "[s0001][s0002][s0005]"),
        ("[s0001-s0099]", "[s0001]"),
        ("[s0005, s9999]", "[s0005]"),
        ("[s0001, see below]", "[s0001, see below]"),
    ],
)
def test_grouped_ids_become_a_marker_each(written: str, kept: str) -> None:
    doc = small_doc()
    answer = chat.clean(f"It is fast {written}.", doc)
    assert answer == f"It is fast {kept}."
    assert "".join(f"[{c.sentence_id}]" for c in chat.citations(answer, doc)) == (kept if "see" not in kept else "")


def test_the_figure_list_names_each_figure_with_its_caption() -> None:
    text = render_figures(small_doc())
    assert "## Figures and tables" in text
    assert "[fig_0] Figure 1, page 2: Time against input size." in text
    assert render_figures(small_doc().model_copy(update={"figures": []})) == ""
