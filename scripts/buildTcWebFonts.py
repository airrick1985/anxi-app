#!/usr/bin/env python3
"""產生網頁用繁體字型（思源宋體、思源黑體，各含一般與粗體）：切片方式與 buildKaiWebFont.py 相同。

用途：合約套印的「內建繁體」字型，畫面顯示與 PDF 輸出都用這些檔，不靠各電腦安裝的字型。
輸出：public/fonts/<目錄>/<目錄>.css 與 *.woff2（已提交進版控，字型檔更新時才需要重跑）。

用法：
  python3 -m venv .venv && .venv/bin/pip install fonttools brotli
  .venv/bin/python scripts/buildTcWebFonts.py

字型授權：Noto Sans TC／Noto Serif TC，SIL OFL 1.1（版權聲明保留在字型檔的 name 表）。
"""
import shutil
import sys

from fontTools.ttLib import TTFont

from buildKaiWebFont import RARE_CHUNK_SIZE, RARE_RANGES, ROOT, format_unicode_range, load_frequency_slices, write_subset

SOURCES = ROOT / 'functions' / 'assets' / 'fonts'
# 目錄名稱＝CSS 字族名稱（src/utils/contractPrint/webFonts.js 以此對應）
FACES = [
    ('noto-serif-tc-regular', 'NotoSerifTC-Regular.otf'),
    ('noto-serif-tc-bold', 'NotoSerifTC-Bold.otf'),
    ('noto-sans-tc-regular', 'NotoSansTC-Regular.otf'),
    ('noto-sans-tc-bold', 'NotoSansTC-Bold.otf'),
]


def build(name, source, slices):
    available = set(TTFont(str(source), lazy=True).getBestCmap())
    groups = []
    covered = set()
    for cps in slices:
        hit = (cps & available) - covered
        if hit:
            groups.append(hit)
            covered |= hit
    rare = sorted(cp for cp in available - covered if any(lo <= cp <= hi for lo, hi in RARE_RANGES))
    for i in range(0, len(rare), RARE_CHUNK_SIZE):
        groups.append(set(rare[i:i + RARE_CHUNK_SIZE]))

    out_dir = ROOT / 'public' / 'fonts' / name
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)

    rules = []
    total = 0
    for index, cps in enumerate(groups):
        file = f'{index:03d}.woff2'
        write_subset(cps, out_dir / file, source)
        total += (out_dir / file).stat().st_size
        rules.append(
            '@font-face{'
            f"font-family:'{name}';font-style:normal;font-weight:400;font-display:swap;"
            f"src:url({file}) format('woff2');"
            f'unicode-range:{format_unicode_range(cps)}'
            '}'
        )
    header = f'/* {source.stem}（SIL OFL 1.1）；由 scripts/buildTcWebFonts.py 產生，請勿手動修改 */\n'
    (out_dir / f'{name}.css').write_text(header + '\n'.join(rules) + '\n')
    print(f'{name}：{len(groups)} 個檔、{sum(len(g) for g in groups)} 字、{total / 1024 / 1024:.1f} MB', flush=True)


def main():
    slices = load_frequency_slices(sys.argv[1] if len(sys.argv) > 1 else None)
    for name, file in FACES:
        build(name, SOURCES / file, slices)


if __name__ == '__main__':
    main()
