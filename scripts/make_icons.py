"""Draw the app icon (a sprout) and write it as SVG and PNGs into web/public/icons (SPEC 19.1).

The drawing is a few ellipses and a rounded stem on a 512 grid, defined once below and written
both ways: as SVG (the vector icon) and rendered with Pillow at 4x and scaled down (the PNGs
iOS and the manifest need). The maskable icon draws the same sprout at 70% so it stays inside
the 80% safe zone that Android masks to. Colors are the soft style's tokens (`--bg`, `--accent`)
plus a lighter leaf and a soil brown. Rerun after changing the drawing:

    uv run python scripts/make_icons.py
"""

import math
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "web" / "public" / "icons"
GRID = 512
SUPERSAMPLE = 4

BG = "#faf6ef"  # --bg (soft)
STEM = "#2f7350"  # --accent (soft)
LEAF = "#4a9a6c"
SOIL = "#8a5a3b"


@dataclass(frozen=True)
class Ellipse:
    cx: float
    cy: float
    rx: float
    ry: float
    rotate: float  # degrees, clockwise as in SVG's rotate()
    fill: str


@dataclass(frozen=True)
class Stem:
    x: float
    y: float
    width: float
    height: float
    fill: str


SHAPES: tuple[Ellipse | Stem, ...] = (
    Stem(x=242, y=196, width=28, height=236, fill=STEM),
    Ellipse(cx=184, cy=214, rx=82, ry=38, rotate=30, fill=LEAF),
    Ellipse(cx=328, cy=170, rx=92, ry=42, rotate=-30, fill=STEM),
    Ellipse(cx=256, cy=440, rx=156, ry=58, rotate=0, fill=SOIL),
)


def svg(scale: float = 1.0) -> str:
    """The icon as SVG on the 512 grid; `scale` shrinks the sprout about the centre."""
    offset = GRID * (1 - scale) / 2
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {GRID} {GRID}">',
        f'<rect width="{GRID}" height="{GRID}" fill="{BG}"/>',
        f'<g transform="translate({offset:g} {offset:g}) scale({scale:g})">',
    ]
    for s in SHAPES:
        if isinstance(s, Stem):
            parts.append(
                f'<rect x="{s.x:g}" y="{s.y:g}" width="{s.width:g}" height="{s.height:g}" '
                f'rx="{s.width / 2:g}" fill="{s.fill}"/>'
            )
        else:
            parts.append(
                f'<ellipse cx="{s.cx:g}" cy="{s.cy:g}" rx="{s.rx:g}" ry="{s.ry:g}" '
                f'transform="rotate({s.rotate:g} {s.cx:g} {s.cy:g})" fill="{s.fill}"/>'
            )
    parts.append("</g></svg>")
    return "".join(parts) + "\n"


def _ellipse_points(e: Ellipse, k: float, offset: float) -> list[tuple[float, float]]:
    theta = math.radians(e.rotate)
    points = []
    for i in range(360):
        t = math.radians(i)
        x = e.rx * math.cos(t)
        y = e.ry * math.sin(t)
        points.append(
            (
                (e.cx + x * math.cos(theta) - y * math.sin(theta)) * k + offset,
                (e.cy + x * math.sin(theta) + y * math.cos(theta)) * k + offset,
            )
        )
    return points


def png(size: int, scale: float = 1.0) -> Image.Image:
    """The icon rendered at `size` pixels, square and opaque (iOS adds its own corners)."""
    big = size * SUPERSAMPLE
    image = Image.new("RGB", (big, big), BG)
    draw = ImageDraw.Draw(image)
    k = big / GRID * scale
    offset = big * (1 - scale) / 2
    for s in SHAPES:
        if isinstance(s, Stem):
            box = (
                s.x * k + offset,
                s.y * k + offset,
                (s.x + s.width) * k + offset,
                (s.y + s.height) * k + offset,
            )
            draw.rounded_rectangle(box, radius=s.width * k / 2, fill=s.fill)
        else:
            draw.polygon(_ellipse_points(s, k, offset), fill=s.fill)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "icon.svg").write_text(svg())
    png(192).save(OUT / "icon-192.png", optimize=True)
    png(512).save(OUT / "icon-512.png", optimize=True)
    png(512, scale=0.7).save(OUT / "icon-maskable-512.png", optimize=True)
    png(180).save(OUT / "apple-touch-icon.png", optimize=True)
    print(f"wrote icons to {OUT}")


if __name__ == "__main__":
    main()
