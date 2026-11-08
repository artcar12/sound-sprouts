"""SVG charts for the SLP summary PDF (SPEC 14, TASK-18): pure functions, no browser."""

import xml.etree.ElementTree as ET

from app.reports.charts import (
    OTHER_COLOR,
    SERIES_COLORS,
    BarSegment,
    LineSeries,
    fold_top,
    line_chart,
    nice_max,
    series_color,
    stacked_bars,
)

NS = "{http://www.w3.org/2000/svg}"


def parse(svg: str) -> ET.Element:
    root = ET.fromstring(svg)
    assert root.tag == f"{NS}svg"
    return root


def test_line_chart_draws_runs_and_lone_points_with_a_gap() -> None:
    svg = line_chart(
        "Accuracy",
        ["Nov 2", "Nov 9", "Nov 16", "Nov 23"],
        [LineSeries("Word", [50.0, 75.0, None, 100.0], SERIES_COLORS[0])],
    )
    root = parse(svg)
    (line,) = root.iter(f"{NS}polyline")  # weeks 1-2 joined; week 4 alone is a dot
    assert len(line.get("points", "").split()) == 2
    assert len(list(root.iter(f"{NS}circle"))) == 3
    assert root.find(f"{NS}title").text == "Accuracy"


def test_line_chart_values_map_onto_the_axis_and_clamp() -> None:
    root = parse(line_chart("t", ["a", "b"], [LineSeries("s", [0.0, 140.0], "#000000")]))
    ys = [float(c.get("cy")) for c in root.iter(f"{NS}circle")]
    assert ys[0] > ys[1]  # 0 at the bottom, the top clamps at 100
    top = min(float(t.get("y")) for t in root.iter(f"{NS}text") if t.text == "100%")
    assert abs(ys[1] - (top - 3)) < 0.2


def test_line_chart_marks_level_changes_and_legends_each_series() -> None:
    root = parse(
        line_chart(
            "t",
            ["a", "b", "c"],
            [
                LineSeries("Word", [10.0, 20.0, None], SERIES_COLORS[0]),
                LineSeries("Phrase", [None, None, 30.0], SERIES_COLORS[1], dashed=True),
            ],
            markers=[2],
        )
    )
    dashed = [ln for ln in root.iter(f"{NS}line") if ln.get("stroke-dasharray") == "3 3"]
    assert len(dashed) == 1
    texts = [t.text for t in root.iter(f"{NS}text")]
    assert "Word" in texts and "Phrase" in texts


def test_labels_are_escaped() -> None:
    svg = line_chart("<b>&", ["<x>"], [LineSeries('"q" & <s>', [1.0], "#000000")])
    root = parse(svg)  # would not parse unescaped
    assert root.get("aria-label") == "<b>&"
    assert '"q" & <s>' in [t.text for t in root.iter(f"{NS}text")]


def test_many_weeks_thin_out_the_x_labels() -> None:
    labels = [f"W{i}" for i in range(52)]
    root = parse(line_chart("t", labels, [LineSeries("s", [None] * 52, "#000000")]))
    shown = [t.text for t in root.iter(f"{NS}text") if t.text in labels]
    assert 4 <= len(shown) < 52 and shown[0] == "W0"


def test_stacked_bars_stack_segments_in_order() -> None:
    root = parse(
        stacked_bars(
            "Errors",
            ["a", "b", "c"],
            [
                BarSegment("Fronting", SERIES_COLORS[0], [2, 0, 1]),
                BarSegment("Other types", OTHER_COLOR, [1, 0, 0]),
            ],
        )
    )
    rects = list(root.iter(f"{NS}rect"))
    assert [r.get("fill") for r in rects] == [SERIES_COLORS[0], OTHER_COLOR, SERIES_COLORS[0]]
    h = [float(r.get("height")) for r in rects]
    assert abs(h[0] - 2 * h[2]) < 0.2 and abs(h[1] - h[2]) < 0.2
    # The second segment sits on top of the first.
    assert float(rects[1].get("y")) + h[1] <= float(rects[0].get("y")) + 0.1


def test_stacked_bars_with_nothing_draw_no_bars() -> None:
    root = parse(stacked_bars("Errors", ["a"], [BarSegment("x", "#000000", [0])]))
    assert list(root.iter(f"{NS}rect")) == []


def test_nice_max_and_series_colors() -> None:
    assert [nice_max(n) for n in (0, 3, 5, 7, 11, 999, 1001)] == [4, 4, 5, 8, 20, 1000, 2000]
    assert series_color(0) == "#2a78d6" and series_color(5) == series_color(0)


def test_fold_top_keeps_five_and_sums_the_rest() -> None:
    types = ["a", "b", "c", "d", "e", "f", "g"]
    counts = [{"a": 1, "f": 2, "g": 3}, {"b": 1}]
    kept, rest = fold_top(types, counts)
    assert kept == ["a", "b", "c", "d", "e"]
    assert rest == [5, 0]
