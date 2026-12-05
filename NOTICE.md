# Notices

- `kit/` is the MGU App Kit from
  [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (as in
  eroobeeroo/idrive7-apps at 0649fe6), MIT licence: `kit/LICENSE`. Its fonts keep their own licences
  (`kit/runtime/fonts`).
- `cluster_render_client.js` (in `shared/` and each app that draws on the cluster) is the cluster render service's
  Node client from
  [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) (`native/cluster-render`),
  MPL-2.0, as its header says.
- Everything else: Copyright (C) 2026 eroobeeroo, GPL-3.0-or-later (`LICENSE`).

## Barlow Semi Condensed (the cluster font)

The cluster glyph atlases (`shared/font_bold.wad`, `shared/font_light.wad`, made by `tools/bake_font.py`) are
drawn from Barlow Semi Condensed, Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow),
used under the SIL Open Font License 1.1. The licence's full text ships with each app as `NOTICE`
(`shared/NOTICE`).

## Orbitron, Bangers, Teko and Anton (the themes' fonts)

The themes' glyph atlases in `apps/cluster_layouts/` (`font_neon.wad`, `font_comic.wad`, `font_stadium.wad`, `font_poster.wad`,
made by `tools/bake_font.py --themes`) are drawn from Orbitron (Copyright 2018 The Orbitron Project Authors,
https://github.com/theleagueof/orbitron, Reserved Font Name "Orbitron"), Bangers (Copyright 2010 The Bangers
Project Authors, https://github.com/googlefonts/bangers) and Teko (Copyright 2023 The Teko Project Authors,
https://www.github.com/googlefonts/teko) and Anton (Copyright 2020 The Anton Project Authors,
https://github.com/googlefonts/AntonFont.git), each used under the SIL Open Font License 1.1, whose full texts are
in `apps/cluster_layouts/NOTICE_FONTS`. The atlases are named by their use, not the faces' names.

## Car Lyrics (the lyrics' now-playing fields and uplink resolver)

`apps/cluster_layouts/lyrics.js` adapts parts of Car Lyrics (arefahmad/idrive7-apps, `apps/aref_carlyrics`,
`kit/runtime/uplink.js`), MIT License, Copyright (c) 2026 Aref: the permission notice applies to those parts.
Lyrics are fetched from LRCLIB (https://lrclib.net) at run time; none are stored in this repository.
