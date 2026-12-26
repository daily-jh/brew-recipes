"""Pretendard에서 이 홈페이지가 쓰는 글자만 남긴다.  사용법: python3 src/fonts/subset.py <PretendardVariable.woff2>"""
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
files = [p for p in HERE.parent.iterdir() if p.suffix in (".js", ".html", ".py")]
chars = {c for p in files for c in p.read_text(encoding="utf-8") if c.isprintable()} | {chr(c) for c in range(32, 127)}
font = TTFont(sys.argv[1])
options = subset.Options(flavor="woff2", layout_features=["kern", "tnum", "calt", "ccmp", "locl", "mark", "mkmk"])
tool = subset.Subsetter(options)
tool.populate(text="".join(chars))
tool.subset(font)
# OFL의 예약 이름 규칙에 맞춰 고친 글꼴에는 다른 이름을 쓴다.
for record in font["name"].names:
    if record.nameID in (1, 3, 4, 6, 16, 25):
        font["name"].setName("BrewSans" if record.nameID in (6, 25) else "Brew Sans", record.nameID, record.platformID, record.platEncID, record.langID)
subset.save_font(font, str(HERE / "brew-sans.woff2"), options)
(HERE / "glyphs.txt").write_text("".join(sorted(chars)) + "\n", encoding="utf-8")
