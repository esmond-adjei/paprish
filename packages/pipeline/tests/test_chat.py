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


def test_the_figure_list_names_each_figure_with_its_caption() -> None:
    text = render_figures(small_doc())
    assert "## Figures and tables" in text
    assert "[fig_0] Figure 1, page 2: Time against input size." in text
    assert render_figures(small_doc().model_copy(update={"figures": []})) == ""
