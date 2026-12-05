'use strict';
/**
 * layout_fx.js - what the newer themes (Neon Drive, Matchday, Hyper Mode) share: texts with effects
 * (shaders_themes.js FXTEXT_FS, DOTTEXT_FS), the shift lights, rev bar and fuel block, readings turned into a
 * few steps for the backgrounds (so a uniform changes rarely), and the map and stock-centre arrangements.
 */
const C = require('./layout_common');
const TS = require('./shaders_themes');

const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** v (0..1) to the nearest of n steps: a background's input changes only when it crosses one. */
const step = (v, n) => Math.round(clamp01(v) * n) / n;
/** The revs between 1000 and the red line, 0..1. */
const revFrac = (o, d) => (C.isNum(d.rpm) ? clamp01((d.rpm - 1000) / (C.rpmScale(o).red * 1000 - 1000)) : 0);
/** Speed (km/h) 0..1 of 200. */
const speedFrac = (d) => (C.isNum(d.speed) ? clamp01(d.speed / 200) : 0);
/** True in a sport mode (the car's drive mode, or S / M on the selector). */
const sporty = (d) => /SPORT|XTRABOOST|MANUAL/.test(String(C.modeText(d, { mode: '' }) || '').toUpperCase());

/**
 * Text with effects. style(t, d) -> { fill, fill2, alpha, line: [hex, a], shadow: [hex, a], glow: [hex, a] };
 * fx { outline (field units, to 0.35), dx, dy (glyph heights), shine (seconds a sweep, 0 none), chrome }.
 */
function fxText(key, x, y, w, h, txt, style, fx, extra) {
    fx = fx || {};
    const colors = (t, d) => {
        const s = style(t, d);
        return { color: [s.fill, s.alpha === undefined ? 1 : s.alpha], color2: s.fill2 || s.fill,
            line: s.line || ['#000000', 0], shadow: s.shadow || ['#000000', 0], glow: s.glow || ['#000000', 0] };
    };
    return Object.assign(C.text(key, x, y, w, h, txt, colors), {
        fs: TS.FXTEXT_FS, time: !!fx.shine,
        params: { u_fx: [fx.outline || 0, fx.dx || 0, fx.dy || 0, fx.shine || 0], u_chrome: [fx.chrome ? 1 : 0] },
    }, extra || {});
}
/** Text on a board of LED lamps: style(t, d) -> { on, off, board }; pitch: the lamps' spacing in px. */
function dotText(key, x, y, w, h, txt, style, pitch, extra) {
    return Object.assign(C.text(key, x, y, w, h, txt, (t, d) => { const s = style(t, d); return { color: [s.on, 1], off: s.off, board: s.board }; }), {
        fs: TS.DOTTEXT_FS, time: true, params: { u_dot: [pitch || 8, 0.4, 1] },
    }, extra || {});
}

/** The shift lights, green to amber to red, all flashing at the red line. colours(t) -> { off, green, yellow, red }. */
function shiftLights(o, x, y, w, h, count, colours, round) {
    const red = C.rpmScale(o).red * 1000, from = red - 2500, at = red - 300;
    return {
        key: 'shift', kind: 'leds', x, y, w, h, max: 1,
        value: (d) => (C.isNum(d.rpm) ? clamp01((d.rpm - from) / (at - from)) : 0),
        params: { u_count: [count], u_soft: [round ? 1 : 0], u_shape: [round ? 0 : 1] },
        dyn: (d) => ({ u_flash: [C.isNum(d.rpm) && d.rpm >= at ? 1 : 0] }),
        colors: colours,
    };
}
/** The segmented rev bar, red from the red line. colours(t) -> { track, fill0, fill1, redc, tip, tick, num }. */
function rpmBar(o, x, y, w, h, colours, segments) {
    const r = C.rpmScale(o);
    return { key: 'rpmBar', kind: 'band', x, y, w, h,
        params: { u_geo: [4, h / 2, 0, Math.max(4, h - 6)], u_span: [0, 0, segments || 32, 0.3], u_marks: [0, 0, 0, 0], u_red: [r.red / r.max], u_soft: [1] },
        colors: colours, value: (d) => (C.isNum(d.rpm) ? d.rpm / 1000 / r.max : 0), max: 1, sweep: true };
}
/** Fuel: a label, the range in big figures, a segmented bar. label/value: text styles; bar: band colours. */
function fuelBlock(o, x, y, w, kit) {
    return [
        kit.label('fuelLbl', x, y, w, 28, kit.fuelWord || 'FUEL', { align: 0 }),
        kit.value('fuel', x, y + 34, w, 50, (d) => C.distText(o, d.frange), { align: 0 }),
        C.bar('fuelBar', x, y + 90, w, 20, (d) => (C.isNum(d.fuelPct) ? d.fuelPct / 100 : 0), kit.bar, 10),
    ];
}

/**
 * The map and stock-centre arrangements, the same for each theme (as Mario Night's): kit gives the pieces.
 *   kit.bg(key, x, y, w, h), kit.speed / kit.unit / kit.gear / kit.mode (key, x, y, w, h, extra),
 *   kit.shift(o, x, y, w, h, n), kit.rpm(o, x, y, w, h), kit.fuel(o, x, y, w)
 */
function arrange(o, kit) {
    const centre = o.centre || 'info';
    if (centre === 'map') {
        const bot = C.MAP.y + C.MAP.h;
        return C.aroundMap().map((r, i) => kit.bg('bg' + i, r.x, r.y, r.w, r.h)).concat(
            [
                kit.gear('gear', 40, 208, 360, 74),
                kit.speed('speedDigits', 30, 282, 370, 130),
                kit.unit('speedUnit', 30, 414, 370, 24),
                kit.rpm(o, 560, bot + 10, 800, 28),
                kit.mode('mode', 1670, bot, 220, 26, { align: 0 }),
            ],
            kit.fuel(o, 1670, 480, 220),
        );
    }
    if (centre === 'stock') {
        return [kit.bg('bgL', 0, 0, 566, 720), kit.bg('bgR', 1104, 0, 816, 720)].concat(
            [
                kit.shift(o, 130, 160, 390, 36, 10),
                kit.rpm(o, 60, 200, 460, 28),
                kit.gear('gear', 60, 236, 460, 90),
                kit.speed('speedDigits', 60, 330, 460, 170),
                kit.unit('speedUnit', 60, 502, 460, 26),
                kit.mode('mode', 60, 590, 300, 30, { align: 0 }),
            ],
            kit.fuel(o, 1120, 200, 260),
        );
    }
    return null;
}

module.exports = { clamp01, step, revFrac, speedFrac, sporty, fxText, dotText, shiftLights, rpmBar, fuelBlock, arrange };
