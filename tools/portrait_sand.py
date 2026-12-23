"""Turns a picture on a black background into the grains of sand of the front page.

Reads the position and the brightness of every pixel that is not black, and writes them to
assets/portrait-sand.js. index.html ("Sand") makes one grain from each of them.

usage: python -X utf8 tools/portrait_sand.py <picture.png>        (needs Pillow and numpy)

The data is a script, not a picture, because a page that is opened from the disk (file://) may load
a script but may not read the pixels of a picture.

  runs   where the lit pixels are: pairs of numbers (dark pixels to skip, lit pixels that follow),
         row by row. A number is written in base 32, lowest digit first; a digit has 32 added to it
         when another digit follows.
  light  one character per lit pixel: its brightness, 0 to 63.
Both use the 64 characters of ABC below.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

BLACK = 8      # a pixel up to this brightness (of 255) counts as black
ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
OUT = Path(__file__).resolve().parent.parent / 'assets' / 'portrait-sand.js'


def number(n):
    out = ''
    while True:
        digit, n = n & 31, n >> 5
        out += ABC[digit + (32 if n else 0)]
        if not n:
            return out


def main(path):
    rgba = Image.open(path).convert('RGBA')
    black = Image.new('RGBA', rgba.size, (0, 0, 0, 255))
    grey = np.asarray(Image.alpha_composite(black, rgba).convert('L')).astype(int)
    lit = grey > BLACK
    rows, cols = np.where(lit.any(1))[0], np.where(lit.any(0))[0]
    cut = (slice(rows[0], rows[-1] + 1), slice(cols[0], cols[-1] + 1))   # without the black border
    grey, lit = grey[cut], lit[cut]
    h, w = grey.shape

    flat = np.concatenate(([0], lit.ravel().astype(int), [0]))
    starts, ends = np.where(np.diff(flat) == 1)[0], np.where(np.diff(flat) == -1)[0]
    runs, at = [], 0
    for a, b in zip(starts, ends):
        runs.append(number(int(a - at)) + number(int(b - a)))
        at = b
    light = ''.join(ABC[int(round(v * 63 / 255))] for v in grey[lit])

    OUT.write_text(
        '/* Made by tools/portrait_sand.py; do not edit by hand. */\n'
        f"window.PORTRAIT_SAND = {{\n  w: {w}, h: {h}, count: {len(light)},\n"
        f"  runs: '{''.join(runs)}',\n  light: '{light}'\n}};\n", encoding='ascii', newline='\n')
    print(f'{len(light)} grains from {w} x {h} pixels -> {OUT} ({OUT.stat().st_size} bytes)')


main(sys.argv[1])
