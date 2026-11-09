"""Inline SVG charts for the SLP summary PDF (SPEC 14, TASK-18), drawn in Python.

Pure functions: data in, an SVG string out, no database and no browser. WeasyPrint draws the
SVG in the PDF. Colors are the screen's chart series tokens (SPEC 3.2, `--chart-1` to
`--chart-5` and `--chart-other`) as literals, since a PDF has no stylesheet tokens; every label
and title is escaped. Each chart is also printed as a table next to it, so nothing is read from
color alone.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from html import escape

# The screen's series colors in their fixed order (web/src/styles.css, SPEC 3.2), with the soft
# style's values for `--chart-other` (its field-line grey: folded types) and `--chart-untagged`
# (its muted grey: misses with nothing picked). tests/reports/test_charts.py keeps them equal.
SERIES_COLORS = ("#2a78d6", "#c4501f", "#008670", "#6250d6", "#b83f72")
OTHER_COLOR = "#8f8477"
UNTAGGED_COLOR = "#6b6158"
# SPEC 14: the five most frequent error types each get a series, the sixth on fold into one.
# The progress screen's TOP_ERROR_TYPES (web/src/parent/ProgressPage.tsx) is the same number.
FOLD_AFTER = len(SERIES_COLORS)
INK = "#1f2a24"
MUTED = "#5b665f"
GRID = "#d9dcd6"

WIDTH = 520
HEIGHT = 180
LEFT = 40
RIGHT = 12
TOP = 12
BOTTOM = 34
LEGEND_ROW = 16


def series_color(i: int) -> str:
    return SERIES_COLORS[i % len(SERIES_COLORS)]


@dataclass(frozen=True)
class LineSeries:
    label: str
    # One value per x slot (0 to y_max), None where there is no point.
    values: Sequence[float | None]
    color: str
    dashed: bool = False


@dataclass(frozen=True)
class BarSegment:
    label: str
    color: str
    values: Sequence[int]  # one per x slot


def _fmt(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


def _label_step(n: int, plot_w: float) -> int:
    """Show every k-th x label so labels about 52px wide don't overlap."""
    fit = max(1, int(plot_w // 52))
    return max(1, -(-n // fit))


def _frame(title: str, legend: Sequence[tuple[str, str, bool]]) -> tuple[list[str], int]:
    rows = -(-len(legend) // 3) if legend else 0
    height = HEIGHT + rows * LEGEND_ROW
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{height}" '
        f'viewBox="0 0 {WIDTH} {height}" role="img" aria-label="{escape(title)}" '
        f'font-family="sans-serif" font-size="9">',
        f"<title>{escape(title)}</title>",
    ]
    for i, (label, color, dashed) in enumerate(legend):
        x = LEFT + (i % 3) * 160
        y = HEIGHT + (i // 3) * LEGEND_ROW + 4
        dash = ' stroke-dasharray="4 3"' if dashed else ""
        out.append(
            f'<line x1="{x}" y1="{y}" x2="{x + 18}" y2="{y}" stroke="{color}" '
            f'stroke-width="3"{dash}/>'
        )
        out.append(f'<text x="{x + 24}" y="{y + 3}" fill="{INK}">{escape(label)}</text>')
    return out, height


def _axes(
    out: list[str], x_labels: Sequence[str], y_max: float, y_ticks: Sequence[float], y_suffix: str
) -> tuple[float, float]:
    plot_w = WIDTH - LEFT - RIGHT
    plot_h = HEIGHT - TOP - BOTTOM
    for t in y_ticks:
        y = TOP + plot_h - (t / y_max) * plot_h if y_max else TOP + plot_h
        out.append(
            f'<line x1="{LEFT}" y1="{y:.1f}" x2="{WIDTH - RIGHT}" y2="{y:.1f}" stroke="{GRID}"/>'
        )
        out.append(
            f'<text x="{LEFT - 4}" y="{y + 3:.1f}" text-anchor="end" fill="{MUTED}">'
            f"{_fmt(t)}{escape(y_suffix)}</text>"
        )
    n = len(x_labels)
    step = _label_step(n, plot_w)
    slot = plot_w / max(n, 1)
    for i, label in enumerate(x_labels):
        if i % step:
            continue
        x = LEFT + slot * (i + 0.5)
        out.append(
            f'<text x="{x:.1f}" y="{TOP + plot_h + 14}" text-anchor="middle" fill="{MUTED}">'
            f"{escape(label)}</text>"
        )
    return plot_w, plot_h


def line_chart(
    title: str,
    x_labels: Sequence[str],
    series: Sequence[LineSeries],
    *,
    y_max: float = 100.0,
    y_ticks: Sequence[float] = (0, 25, 50, 75, 100),
    y_suffix: str = "%",
    markers: Sequence[int] = (),
) -> str:
    """A line per series over the x slots; a gap where a value is None (a lone point is a dot).
    `markers` are x slots with a dashed vertical line (a level or status change)."""
    out, _height = _frame(title, [(s.label, s.color, s.dashed) for s in series])
    plot_w, plot_h = _axes(out, x_labels, y_max, y_ticks, y_suffix)
    slot = plot_w / max(len(x_labels), 1)

    def xy(i: int, v: float) -> tuple[float, float]:
        v = min(max(v, 0.0), y_max)
        return LEFT + slot * (i + 0.5), TOP + plot_h - (v / y_max) * plot_h

    for m in markers:
        x = LEFT + slot * (m + 0.5)
        out.append(
            f'<line x1="{x:.1f}" y1="{TOP}" x2="{x:.1f}" y2="{TOP + plot_h}" stroke="{MUTED}" '
            f'stroke-dasharray="3 3"/>'
        )
    for s in series:
        dash = ' stroke-dasharray="5 3"' if s.dashed else ""
        run: list[tuple[float, float]] = []
        runs: list[list[tuple[float, float]]] = []
        for i, v in enumerate(s.values):
            if v is None:
                if run:
                    runs.append(run)
                run = []
            else:
                run.append(xy(i, v))
        if run:
            runs.append(run)
        for r in runs:
            if len(r) > 1:
                pts = " ".join(f"{x:.1f},{y:.1f}" for x, y in r)
                out.append(
                    f'<polyline points="{pts}" fill="none" stroke="{s.color}" '
                    f'stroke-width="2"{dash}/>'
                )
            for x, y in r:
                out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.5" fill="{s.color}"/>')
    out.append("</svg>")
    return "".join(out)


def nice_max(v: int) -> int:
    """A round axis top at or above `v` (at least 4)."""
    for top in (4, 5, 8, 10, 20, 25, 40, 50, 100, 200, 250, 500, 1000):
        if v <= top:
            return top
    return -(-v // 1000) * 1000


def stacked_bars(title: str, x_labels: Sequence[str], segments: Sequence[BarSegment]) -> str:
    """One stacked bar per x slot, segments bottom to top in the order given."""
    out, _height = _frame(title, [(s.label, s.color, False) for s in segments])
    totals = [sum(s.values[i] for s in segments) for i in range(len(x_labels))]
    top = nice_max(max(totals, default=0))
    ticks = [top * k / 4 for k in range(5)]
    plot_w, plot_h = _axes(out, x_labels, top, ticks, "")
    slot = plot_w / max(len(x_labels), 1)
    bar_w = max(2.0, slot * 0.6)
    for i in range(len(x_labels)):
        base = TOP + plot_h
        x = LEFT + slot * (i + 0.5) - bar_w / 2
        for s in segments:
            v = s.values[i]
            if v <= 0:
                continue
            h = v / top * plot_h
            base -= h
            out.append(
                f'<rect x="{x:.1f}" y="{base:.1f}" width="{bar_w:.1f}" height="{h:.1f}" '
                f'fill="{s.color}"/>'
            )
    out.append("</svg>")
    return "".join(out)


def fold_top(
    types: Sequence[str], counts: Sequence[dict[str, int]], keep: int = FOLD_AFTER
) -> tuple[list[str], list[int]]:
    """The `keep` most frequent types (in `types` order, most frequent first) and, per slot, the
    sum of the rest (SPEC 14: the five most frequent types, the rest folded into one)."""
    kept = list(types[:keep])
    rest = [sum(n for t, n in c.items() if t not in kept) for c in counts]
    return kept, rest
