#!/usr/bin/env python3
"""產生網頁用標楷體（全字庫正楷體 TW-Kai）：依 unicode-range 切成多個 woff2，瀏覽器只下載用到的字。

用途：匯出文件（客戶資料卡等）的預覽與 PDF 在 Mac、Windows、手機都用同一套標楷體，不靠各機器安裝的字型。
輸出：public/fonts/tw-kai/tw-kai.css 與 tw-kai-*.woff2（已提交進版控，字型檔更新時才需要重跑）。

切法：
  1. 常用字沿用 Google Fonts「Noto Sans TC」的 unicode-range 分組（依使用頻率排序，常用字集中在少數幾個檔）。
  2. 其餘的中日韓統一表意文字與擴充 A 區（罕見人名用字）依字碼順序分組。
  其他文字（阿拉伯文、藏文等）不收。

用法：
  python3 -m venv .venv && .venv/bin/pip install fonttools brotli
  .venv/bin/python scripts/buildKaiWebFont.py

字型授權：數位發展部全字庫正楷體，政府資料開放授權條款第 1 版／SIL OFL 1.1（版權聲明保留在字型檔的 name 表）。
"""
import re
import shutil
import sys
import urllib.request
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'functions' / 'assets' / 'fonts' / 'TW-Kai-98_1.ttf'
OUT_DIR = ROOT / 'public' / 'fonts' / 'tw-kai'
FAMILY = 'TW-Kai'
SLICE_CSS_URL = 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400&display=swap'
# 要用支援 woff2 與 unicode-range 的瀏覽器 UA，Google 才會回傳分組後的樣式表
USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
RARE_CHUNK_SIZE = 400
RARE_RANGES = [(0x3400, 0x4DBF), (0x4E00, 0x9FFF)]


def parse_unicode_range(text):
    cps = set()
    for part in text.split(','):
        part = part.strip()
        if not part:
            continue
        body = part[2:]
        if '-' in body:
            start, end = body.split('-')
            cps.update(range(int(start, 16), int(end, 16) + 1))
        elif '?' in body:
            cps.update(range(int(body.replace('?', '0'), 16), int(body.replace('?', 'f'), 16) + 1))
        else:
            cps.add(int(body, 16))
    return cps


def format_unicode_range(cps):
    parts = []
    ordered = sorted(cps)
    start = prev = ordered[0]
    for cp in ordered[1:] + [None]:
        if cp is not None and cp == prev + 1:
            prev = cp
            continue
        parts.append(f'U+{start:x}' if start == prev else f'U+{start:x}-{prev:x}')
        if cp is not None:
            start = prev = cp
    return ', '.join(parts)


def load_frequency_slices(path=None):
    if path:
        css = Path(path).read_text()
    else:
        request = urllib.request.Request(SLICE_CSS_URL, headers={'User-Agent': USER_AGENT})
        css = urllib.request.urlopen(request, timeout=30).read().decode('utf-8')
    slices = [parse_unicode_range(m.group(1)) for m in re.finditer(r'unicode-range:\s*([^;]+);', css)]
    if len(slices) < 50:
        raise SystemExit(f'分組樣式表只有 {len(slices)} 組，可能沒有取得分組版本')
    return slices


def write_subset(cps, target, source=SOURCE):
    options = subset.Options()
    options.flavor = 'woff2'
    options.hinting = False
    options.desubroutinize = True
    options.notdef_outline = True
    options.layout_features = []
    font = subset.load_font(str(source), options)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=cps)
    subsetter.subset(font)
    subset.save_font(font, str(target), options)


def main():
    slices = load_frequency_slices(sys.argv[1] if len(sys.argv) > 1 else None)
    available = set(TTFont(str(SOURCE), lazy=True).getBestCmap())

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

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True)

    rules = []
    total = 0
    for index, cps in enumerate(groups):
        name = f'tw-kai-{index:03d}.woff2'
        write_subset(cps, OUT_DIR / name)
        total += (OUT_DIR / name).stat().st_size
        rules.append(
            '@font-face{'
            f"font-family:'{FAMILY}';font-style:normal;font-weight:400;font-display:swap;"
            f"src:url({name}) format('woff2');"
            f'unicode-range:{format_unicode_range(cps)}'
            '}'
        )
        print(f'{name}: {len(cps)} 字', flush=True)

    header = '/* 全字庫正楷體 TW-Kai（數位發展部，政府資料開放授權條款第 1 版／SIL OFL 1.1）；由 scripts/buildKaiWebFont.py 產生，請勿手動修改 */\n'
    (OUT_DIR / 'tw-kai.css').write_text(header + '\n'.join(rules) + '\n')
    print(f'完成：{len(groups)} 個檔、{sum(len(g) for g in groups)} 字、{total / 1024 / 1024:.1f} MB')


if __name__ == '__main__':
    main()
