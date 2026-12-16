"""Build the static iOS weights from the licensed Next Block Display outlines.

Run with Python, fonttools and skia-pathops. The generated fonts are checked in,
so Xcode builds don't need Python packages.
"""
from pathlib import Path

import pathops
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.otlLib.builder import buildStatTable

DEST = Path(__file__).resolve().parent
SOURCE = DEST.parents[1] / "WickCentral.App/Resources/Fonts/NextBlockDisplay-Regular.ttf"


def make_weight(style, weight, stem):
    font = TTFont(SOURCE, recalcTimestamp=False)
    source = font.getGlyphSet()
    metrics = font["hmtx"].metrics
    outlines = {}
    # Keep baselines and kerning, allowing a little extra width for the thicker stems.
    extra = round(stem * 0.62)
    for name in font.getGlyphOrder():
        path = pathops.Path()
        source[name].draw(path.getPen(glyphSet=source))
        if not len(path):
            continue
        stroke = pathops.Path(path)
        stroke.stroke(stem, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
        stroke.convertConicsToQuads()
        shape = pathops.op(path, stroke, pathops.PathOp.UNION, clockwise=True)
        pen = TTGlyphPen(None)
        shape.draw(TransformPen(Cu2QuPen(pen, 0.8), (1, 0, 0, 1, extra / 2, 0)))
        glyph = pen.glyph()
        assert glyph.numberOfContours > 0, name
        glyph.recalcBounds(font["glyf"])
        outlines[name] = glyph
        width, _ = metrics[name]
        metrics[name] = (width + extra if width else 0, glyph.xMin)

    for name, glyph in outlines.items():
        font["glyf"][name] = glyph
    # Hints for the old points are invalid once the contours have changed.
    if "prep" in font:
        del font["prep"]
    os2 = font["OS/2"]
    os2.usWeightClass = weight
    os2.panose.bWeight = weight // 100 + 2
    os2.fsSelection = (os2.fsSelection & ~0x60) | (0x20 if weight == 700 else 0)
    os2.recalcAvgCharWidth(font)
    font["head"].macStyle = int(weight == 700)
    family = "Next Block Display"
    full = f"{family} {style}"
    postscript = f"NextBlockDisplay-{style}"
    names = {1: family if weight == 700 else full, 2: "Bold" if weight == 700 else "Regular",
             3: f"1.100;NextBlock;{postscript}", 4: full, 6: postscript, 16: family, 17: style}
    for key, value in names.items():
        font["name"].setName(value, key, 3, 1, 1033)
    buildStatTable(font, [dict(tag="wght", name="Weight", values=[dict(value=weight, name=style)])])
    font.save(DEST / f"{postscript}.ttf")


if __name__ == "__main__":
    # Stem increases in the 2048-unit design grid.
    for spec in [("Medium", 500, 42), ("SemiBold", 600, 80), ("Bold", 700, 116), ("Heavy", 800, 148)]:
        make_weight(*spec)
