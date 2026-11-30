#!/usr/bin/env python3
"""Bake Manrope (variable, SIL OFL 1.1) into the kit's glyph atlases: kit/runtime/fonts/<family>.json.

Dev-time only (Pillow with FreeType variation support). Each family is one weight of the variable font at a set of
sizes; each size is one 1024 px wide alpha atlas (zlib, base64) and its glyphs: code point -> [x, y, w, h, ox, oy, adv]
(oy: the glyph's top from the baseline, negative up), as kit/runtime/fonts.js reads them. The glyph set is printable
ASCII, the Polish letters and a few signs.

    python3 -I tools/bake_fonts.py tools/fonts/Manrope-wght.ttf kit/runtime/fonts
"""
import base64
import json
import os
import sys
import zlib

from PIL import Image, ImageDraw, ImageFont

FAMILIES = {                      # family: (weight, sizes)
    'label': (500, [16, 18, 20, 24, 28, 32, 44]),
    'bold': (700, [16, 18, 20, 24, 28, 32, 44, 64]),
    'light': (400, [24, 32, 64, 110]),
    'num': (600, [32, 40, 56, 64, 80, 96, 120, 150]),
}
CHARS = ''.join(chr(c) for c in range(32, 127)) + 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ°·–—×…‘’“”€'
ATLAS_W, PAD = 1024, 2


def bake(path, weight, size):
    font = ImageFont.truetype(path, size)
    try:
        font.set_variation_by_axes([weight])
    except Exception as e:      # a static font: the weight it has
        print('note: no variation axes (' + str(e) + ')', file=sys.stderr)
    ascent, descent = font.getmetrics()
    glyphs, tiles = {}, []
    for ch in CHARS:
        adv = font.getlength(ch)
        l, t, r, b = font.getbbox(ch, anchor='ls')
        w, h = max(0, r - l), max(0, b - t)
        if w == 0 or h == 0:
            glyphs[str(ord(ch))] = [0, 0, 0, 0, 0, 0, round(adv, 2)]
            continue
        im = Image.new('L', (w, h), 0)
        ImageDraw.Draw(im).text((-l, -t), ch, font=font, anchor='ls', fill=255)
        tiles.append((ch, im, l, t, adv))
    # shelf packing, one row height per row
    x = y = row = 0
    places = []
    for ch, im, l, t, adv in tiles:
        if x + im.width + PAD > ATLAS_W:
            x, y, row = 0, y + row + PAD, 0
        places.append((ch, im, x, y, l, t, adv))
        x += im.width + PAD
        row = max(row, im.height)
    atlas_h = y + row + PAD
    atlas = Image.new('L', (ATLAS_W, atlas_h), 0)
    for ch, im, gx, gy, l, t, adv in places:
        atlas.paste(im, (gx, gy))
        glyphs[str(ord(ch))] = [gx, gy, im.width, im.height, l, t, round(adv, 2)]
    return {'size': size, 'ascent': ascent, 'descent': descent, 'atlasW': ATLAS_W, 'atlasH': atlas_h, 'glyphs': glyphs,
            'alpha': base64.b64encode(zlib.compress(atlas.tobytes(), 9)).decode('ascii')}


def main():
    path, out = sys.argv[1], sys.argv[2]
    for fam, (weight, sizes) in FAMILIES.items():
        data = {'family': fam, 'source': 'Manrope[wght].ttf @ ' + str(weight), 'cacheKey': 'manrope-' + str(weight) + '-v1',
                'sizes': [bake(path, weight, s) for s in sizes]}
        with open(os.path.join(out, fam + '.json'), 'w') as f:
            json.dump(data, f, separators=(',', ':'))
        print(fam, weight, sizes, os.path.getsize(os.path.join(out, fam + '.json')), 'bytes')


if __name__ == '__main__':
    main()
