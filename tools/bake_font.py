#!/usr/bin/env python3
"""
bake_font.py - the cluster's glyph atlases, made once from real font files and committed (shared/font_<family>.wad,
the distance field's bytes, and shared/font_baked.js, their metrics; .wad so the app build packages them), so the apps no longer enlarge the kit's small baked bitmaps (64 px at most, drawn at ~250 px: the
letters came out soft and odd).

Font: Barlow Semi Condensed (SIL Open Font License 1.1, shared/NOTICE), a DIN-like face of the kind
instrument clusters use, with upper and lower case. Families:
  bold   SemiBold (figures and text the layouts call bold)
  light  Regular

Each cell: the glyph drawn at 4x, centred, its baseline at BASE of the cell's height (room below it for the
descenders of g j p q y, which 0.86 cut off), as a signed distance field
(0.5 at the outline, SPREAD atlas pixels each side), exactly as shared/font.js made it before. The advance of each
glyph is the font's own, in glyph heights (the cell's height).

    python3 tools/bake_font.py <folder with the BarlowSemiCondensed-*.ttf files>
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
SHARED = os.path.join(HERE, '..', 'shared')
# the glyphs: what the layouts write, now with lower case
CHARS = ("0123456789-°PRNDSMOILCATEHKXFUGBVYWQJZ/ .:%+,'!|()"
         "abcdefghijklmnopqrstuvwxyz~<>=#&*?_")
CELL_W, CELL_H = 56, 64      # a cell (0.875 glyph heights wide: room for m and W)
UP = 4
COLS = 32
SPREAD = 8
SIZE = CELL_H * 0.92         # the font size a glyph is drawn at, in atlas pixels
BASE = 0.79                  # the baseline, of the cell's height
FAMILIES = {'bold': 'BarlowSemiCondensed-SemiBold.ttf', 'light': 'BarlowSemiCondensed-Regular.ttf'}


def cell(font, ch):
    W, H = CELL_W * UP, CELL_H * UP
    im = Image.new('L', (W, H), 0)
    if ch != ' ':
        ImageDraw.Draw(im).text((W / 2, H * BASE), ch, font=font, fill=255, anchor='ms')
    ins = np.asarray(im) >= 128
    to_out = ndimage.distance_transform_edt(ins)        # inside: distance to the nearest outside pixel
    to_in = ndimage.distance_transform_edt(~ins)        # outside: distance to the nearest inside pixel
    sd = np.where(ins, to_out - 0.5, -(to_in - 0.5)) / UP
    sd = sd[UP // 2::UP, UP // 2::UP]                   # one sample a cell pixel, at its centre
    return np.clip(np.round((0.5 + sd / (2 * SPREAD)) * 255), 0, 255).astype(np.uint8)


def bake(src, fam, ttf):
    font = ImageFont.truetype(os.path.join(src, ttf), int(round(SIZE * UP)))
    rows = -(-len(CHARS) // COLS)
    atlas = np.zeros((CELL_H * rows, CELL_W * COLS), np.uint8)
    adv = []
    for k, ch in enumerate(CHARS):
        oy, ox = (k // COLS) * CELL_H, (k % COLS) * CELL_W
        atlas[oy:oy + CELL_H, ox:ox + CELL_W] = cell(font, ch)
        adv.append(round(font.getlength(ch) / (CELL_H * UP), 4))
    with open(os.path.join(SHARED, 'font_' + fam + '.wad'), 'wb') as f:
        f.write(atlas.tobytes())
    print(fam, ttf, atlas.shape[1], 'x', atlas.shape[0], len(CHARS), 'glyphs')
    return {'font': ttf, 'chars': CHARS, 'cellW': CELL_W, 'cellH': CELL_H, 'cols': COLS, 'rows': rows, 'spread': SPREAD, 'adv': adv}


# ---------- the themes' own faces (python3 tools/bake_font.py --themes <folder>) ----------
# Baked into apps/cluster_layouts only (font_<family>.wad and font_themes.js), not shared/: Cluster Centre doesn't
# use them. Each: its folder in <folder> (with the face's OFL.txt), the file, variable-font axes.
# A glyph wider than a cell is squeezed sideways to fit it (its advance with it), so nothing is cut at the cell's edge.
THEMES = {
    # (named by their use, not the face: Orbitron's licence reserves its name for unmodified copies)
    'neon': ('orbitron', 'Orbitron[wght].ttf', {'wght': 800}),
    'comic': ('bangers', 'Bangers-Regular.ttf', {}),
    'stadium': ('teko', 'Teko[wght].ttf', {'wght': 600}),
    'poster': ('anton', 'Anton-Regular.ttf', {}),
}
# a second face in one more row of a theme's atlas, for a few words (a text piece with face: 'alt'): its folder,
# file and the characters it has (up to a row, 32)
ALT = {
    'poster': ('kaushan', 'KaushanScript-Regular.ttf', "SHMBDWunsetahxdirlocmpgyvkw!.' "),
}
APP = os.path.join(HERE, '..', 'apps', 'cluster_layouts')


def open_face(path, axes, size):
    font = ImageFont.truetype(path, size)
    if axes:
        names = [a['name'] if isinstance(a['name'], str) else a['name'].decode() for a in font.get_variation_axes()]
        tags = {'Weight': 'wght', 'Width': 'wdth'}
        font.set_variation_by_axes([axes.get(tags.get(n, n), a['default']) for n, a in zip(names, font.get_variation_axes())])
    return font


def theme_cell(font, ch, room):
    """A glyph's cell; a glyph wider than room (atlas pixels at 4x) squeezed sideways to fit. -> (cell, squeeze)"""
    W, H = CELL_W * UP, CELL_H * UP
    wide = Image.new('L', (W * 3, H), 0)
    if ch != ' ':
        ImageDraw.Draw(wide).text((W * 1.5, H * BASE), ch, font=font, fill=255, anchor='ms')
    box = wide.getbbox()
    k = 1.0
    if box and box[2] - box[0] > room:
        k = room / (box[2] - box[0])
        wide = wide.resize((max(1, int(round(W * 3 * k))), H), Image.LANCZOS)
    left = (wide.size[0] - W) // 2
    im = wide.crop((left, 0, left + W, H))
    ins = np.asarray(im) >= 128
    to_out = ndimage.distance_transform_edt(ins)
    to_in = ndimage.distance_transform_edt(~ins)
    sd = np.where(ins, to_out - 0.5, -(to_in - 0.5)) / UP
    sd = sd[UP // 2::UP, UP // 2::UP]
    return np.clip(np.round((0.5 + sd / (2 * SPREAD)) * 255), 0, 255).astype(np.uint8), k


def bake_theme(src, fam, spec):
    folder, ttf, axes = spec
    path = os.path.join(src, folder, ttf)
    font = open_face(path, axes, int(round(SIZE * UP)))
    room = (CELL_W - 2 * SPREAD * 0.75) * UP      # the ink, plus most of the field's spread each side, fits the cell
    rows = -(-len(CHARS) // COLS)
    atlas = np.zeros((CELL_H * rows, CELL_W * COLS), np.uint8)
    adv, squeezed = [], []
    for k, ch in enumerate(CHARS):
        oy, ox = (k // COLS) * CELL_H, (k % COLS) * CELL_W
        c, f = theme_cell(font, ch, room)
        atlas[oy:oy + CELL_H, ox:ox + CELL_W] = c
        if f < 1:
            squeezed.append(ch)
        adv.append(round(font.getlength(ch) * f / (CELL_H * UP), 4))
    meta = {'font': ttf, 'chars': CHARS, 'cellW': CELL_W, 'cellH': CELL_H, 'cols': COLS, 'rows': rows, 'spread': SPREAD, 'adv': adv}
    if fam in ALT:
        afolder, attf, achars = ALT[fam]
        assert len(achars) <= COLS
        afont = open_face(os.path.join(src, afolder, attf), {}, int(round(SIZE * UP * 0.9)))
        row = np.zeros((CELL_H, CELL_W * COLS), np.uint8)
        aadv = []
        for k, ch in enumerate(achars):
            c, f = theme_cell(afont, ch, room)
            row[:, k * CELL_W:(k + 1) * CELL_W] = c
            aadv.append(round(afont.getlength(ch) * f / (CELL_H * UP), 4))
        atlas = np.vstack([atlas, row])
        meta['rows'] = rows + 1
        meta['alt'] = {'font': attf, 'chars': achars, 'start': rows * COLS, 'adv': aadv}
    with open(os.path.join(APP, 'font_' + fam + '.wad'), 'wb') as f:
        f.write(atlas.tobytes())
    print(fam, ttf, atlas.shape[1], 'x', atlas.shape[0], 'squeezed:', ''.join(squeezed))
    return meta


def bake_themes(src):
    meta = {fam: bake_theme(src, fam, spec) for fam, spec in THEMES.items()}
    faces = [(fam, folder, ttf) for fam, (folder, ttf, _) in THEMES.items()] + [(fam, folder, ttf) for fam, (folder, ttf, _) in ALT.items()]
    lics = {(fam, ttf): open(os.path.join(src, folder, 'OFL.txt')).read() for fam, folder, ttf in faces}
    credits = ''.join(' *   font_%s.wad: %s, %s\n' % (fam, ttf, lics[(fam, ttf)].split('\n')[0].strip()) for fam, _, ttf in faces)
    with open(os.path.join(APP, 'font_themes.js'), 'w') as f:
        f.write("'use strict';\n/*\n * The themes' glyph atlases' metrics (tools/bake_font.py --themes), made from these faces, each used under the\n"
                " * SIL Open Font License 1.1 (the full licences: NOTICE_FONTS in the repository):\n" + credits + " */\n"
                'module.exports = ' + json.dumps(meta, ensure_ascii=False) + ';\n')
    with open(os.path.join(APP, 'NOTICE_FONTS'), 'w') as out:
        out.write("The themes' glyph atlases (font_<name>.wad) are made from these faces, each used under the SIL Open Font License 1.1:\n\n")
        for fam, _, ttf in faces:
            out.write('\n----- font_' + fam + '.wad: ' + ttf + ' -----\n' + lics[(fam, ttf)])


if __name__ == '__main__' and sys.argv[1:2] == ['--themes']:
    bake_themes(sys.argv[2])
elif __name__ == '__main__':
    src = sys.argv[1]
    meta = {fam: bake(src, fam, ttf) for fam, ttf in FAMILIES.items()}
    with open(os.path.join(SHARED, 'font_baked.js'), 'w') as f:
        f.write("'use strict';\n/* The baked glyph atlases' metrics (tools/bake_font.py; Barlow Semi Condensed, SIL OFL 1.1: NOTICE). */\n"
                'module.exports = ' + json.dumps(meta, ensure_ascii=False) + ';\n')
    lic = os.path.join(src, 'OFL.txt')
    with open(lic) as a, open(os.path.join(SHARED, 'NOTICE'), 'w') as b:
        b.write('The cluster glyph atlases (font_bold.wad, font_light.wad) are made from Barlow Semi Condensed,\n'
                'Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow),\n'
                'used under the SIL Open Font License 1.1, below.\n\n' + a.read())
