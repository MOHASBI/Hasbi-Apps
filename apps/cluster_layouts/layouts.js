'use strict';
/**
 * layouts.js - the layouts this app offers, by id. A layout is one file, layout_<id>.js, next to this one
 * (the build ships only top-level .js files); list it here and in app.json's "layout" setting (README.md).
 */
const LAYOUTS = [require('./layout_mario_night'), require('./layout_neon_drive'), require('./layout_matchday'), require('./layout_hyper_mode'), require('./layout_sunset_heat')];
/* with Settings > Frame behind the gear box on: the bezel behind the KOMBI's gear bracket (layout_common.boxBezel),
 * just above the backgrounds. Off (the default, from the car: the frame read as a stray grey box) the box sits on
 * the layout's own black background and its black window disappears into it */
const { boxBezel, MAP, mCar } = require('./layout_common');

/*
 * Settings > Cluster: M car. An M car's KOMBI leaves two more dark boxes in the middle of the panel
 * (layout_common.M_HOLES, about x 778-1054 and 1208-1415, y 274-426), drawn over the layout. Each layout moves
 * its readings out of them here, by piece key and centre: { x, y, w, h } replaced, dy added, or squeeze: the
 * piece and everything inside it narrowed into a new x span (a card and its texts). Digital dash does its own
 * (slim tiles, layout_digital_dash.js). The big rev counters of the dial layouts can't move out of the middle:
 * the boxes sit on their faces (tools/clearance.js lists them; test_engine.js allows only those, M_ON_DIAL).
 */
const M_ON_DIAL = ['rpm', 'rpmUnit', 'rpmArc', 'kwDraw', 'kwRegen', 'kwLbl'];
const shiftAll = (keys, dy) => keys.reduce((m, k) => { m[k] = { dy }; return m; }, {});
const M_MOVES = {
    // the gear over the speed moved left of the boxes
    mario_night: { info: { gear: { x: 420, w: 340 } } },
    neon_drive: { info: { gear: { x: 470, w: 300 } } },
    sunset_heat: { info: { gear: { x: 470, w: 300 } } },
};
function mMoves(L, o, list) {
    const m = (M_MOVES[L.id] || {})[o.centre || 'info'];
    if (!m) return list;
    // leave out first ('-key': kind), so a key two pieces share (a bar and its text) moves the one left
    let out = list.filter((p) => m['-' + p.key] !== p.kind);
    Object.keys(m).filter((k) => k[0] !== '-').forEach((k) => {
        const mv = m[k];
        const p = out.find((q) => q.key === k);
        if (!p) return;
        if (mv.squeeze) {
            const [nx, nw] = mv.squeeze, ox = p.x, ow = p.w, f = nw / ow;
            out = out.map((q) => (q === p || (q.x >= ox && q.x + q.w <= ox + ow && q.y >= p.y && q.y + q.h <= p.y + p.h && q.kind !== 'bg' && !/^bg/.test(q.key))
                ? Object.assign({}, q, { x: Math.round(nx + (q.x - ox) * f), w: Math.round(q.w * f) }) : q));
            return;
        }
        const n = Object.assign({}, p);
        ['x', 'y', 'w', 'h'].forEach((a) => { if (mv[a] !== undefined) n[a] = mv[a]; });
        if (mv.dy) n.y += mv.dy;
        if (mv.dx) n.x += mv.dx;
        out[out.indexOf(p)] = n;
    });
    return out;
}

/*
 * Settings > Lyrics (lyrics.js): two lines along the bottom of the full-screen layouts, under the speed: the line
 * being sung and the next one dimmer (a line too long for one row runs over both); the song and artist when it
 * has no synced lyrics; nothing when nothing plays. The speed's unit makes room for them. In the theme's own
 * font, its text colour with an outline (a layout's lyricStyle(t, d) to change that).
 */
const LYR = { x: 430, w: 1060, y1: 582, h1: 32, y2: 616, h2: 26 };
const MAXG = 32;
function lyricRows() {
    const l = require('./lyrics').lines();
    if (l.state === 'idle') return ['', ''];
    if (l.state !== 'synced') return [l.title.slice(0, MAXG), l.artist.slice(0, MAXG)];
    const now = l.now;
    if (now.length <= MAXG) return [now, l.next.length <= MAXG ? l.next : l.next.slice(0, MAXG - 3).replace(/\s+\S*$/, '') + '...'];
    // too long for a row: split at the space nearest the middle, over both rows
    let cut = now.lastIndexOf(' ', Math.ceil(now.length / 2));
    if (cut < 0 || now.length - cut - 1 > MAXG) cut = now.indexOf(' ', Math.floor(now.length / 2));
    if (cut < 0) cut = MAXG;
    return [now.slice(0, cut).trim().slice(0, MAXG), now.slice(cut).trim().slice(0, MAXG)];
}
let rowsMemo = { at: 0, v: ['', ''] };
const rows = () => { const n = Date.now(); if (n - rowsMemo.at > 40) rowsMemo = { at: n, v: lyricRows() }; return rowsMemo.v; };
function lyricPieces(L) {
    const { fxText } = require('./layout_fx');
    const style = (a) => (t, d) => Object.assign({ fill: t.text || '#ffffff', line: [t.ink || '#000000', 0.9], glow: [t.glow || '#000000', 0.25] },
        L.lyricStyle ? L.lyricStyle(t, d) : {}, { alpha: a });
    return [
        fxText('lyric1', LYR.x, LYR.y1, LYR.w, LYR.h1, () => rows()[0], style(1), { outline: 0.1 }),
        fxText('lyric2', LYR.x, LYR.y2, LYR.w, LYR.h2, () => rows()[1], style(0.7), { outline: 0.1 }),
    ];
}

LAYOUTS.forEach((L) => {
    const own = L.pieces;
    L.pieces = (o) => {
        let list = (own(o) || []).slice();
        if (o && o.lyrics && (o.centre || 'info') === 'info') list = list.filter((p) => p.key !== 'speedUnit').concat(lyricPieces(L));
        if (mCar(o)) list = mMoves(L, o, list);
        if (!o || o.boxBezel !== true) return list;
        let i = 0;
        while (i < list.length && /^bg/.test(list[i].key)) i++;
        const b = boxBezel();
        // with the map: from the map's right edge (the map's own picture runs under the bracket's left end)
        if (o && o.centre === 'map') { const r = b.x + b.w; b.x = MAP.x + MAP.w; b.w = r - b.x; }
        list.splice(i, 0, b);
        return list;
    };
});
const byId = (id) => LAYOUTS.find((l) => l.id === id) || LAYOUTS[0];
module.exports = { LAYOUTS, byId, M_MOVES, M_ON_DIAL };
