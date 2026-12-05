'use strict';
/**
 * layout_neon_drive.js - "Neon Drive": an eighties synthwave sunset. A striped sun sinks behind wireframe
 * mountains, palm silhouettes stand at the sides, and a neon grid runs towards you below the horizon, faster
 * the faster you drive (still when you stop). The speed in chrome with a pink outline, the gear in neon, all
 * in a wide techno face (Orbitron, font_themes.js). Colours: a pink-and-orange sunset (comfort), a red one
 * (sport), a teal night (efficient). An original design: shapes and text drawn by the engine.
 */
const C = require('./layout_common');
const F = require('./layout_fx');
const TS = require('./shaders_themes');

const BASE = {
    top: '#0b0322', mid: '#3a0c5e', hor: '#ff3d8b', sun1: '#ffe66b', sun2: '#ff2e88', mount: '#1a0733',
    rim: '#ff4fd8', floor: '#0a0218', grid: '#ff3ccf', palm: '#12031f',
    text: '#ffffff', cyan: '#2de2ff', neon: '#ff3ccf', dim: '#c9b6ff', track: '#1b0b33', red: '#ff2a4a',
    off: '#1a1030', green: '#2de2ff', yellow: '#ffb02e', num: '#ffffff', glow: '#ff3ccf', accent: '#ff3ccf',
};
const PALETTES = {
    comfort: { mode: 'COMFORT' },
    sport: { mid: '#4a0820', hor: '#ff4a1c', sun1: '#ffd24a', sun2: '#ff1d3a', rim: '#ff5a3c', grid: '#ff3b3b',
        neon: '#ff3b3b', glow: '#ff3b3b', accent: '#ff3b3b', mount: '#24040f', mode: 'SPORT' },
    efficient: { top: '#020b1e', mid: '#06345a', hor: '#22e0c8', sun1: '#e8fff6', sun2: '#18c9e8', mount: '#041a2e',
        rim: '#34f5ff', grid: '#20f0d0', neon: '#20f0d0', glow: '#20f0d0', accent: '#20f0d0', palm: '#021020', mode: 'EFFICIENT' },
};
const pal = (look) => Object.assign({}, BASE, PALETTES[look] || PALETTES.comfort);

/* the grid's speed: rows a second, in steps of 20 km/h (a change of step makes the grid jump a little, so few) */
const gridRate = (d) => (C.isNum(d.speed) && d.speed > 3 ? Math.round(Math.min(d.speed, 240) / 20) * 0.45 + 0.4 : 0);

const sky = (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.SYNTH_FS, time: true, z: -210, x, y, w, h,
    params: { u_origin: [x, y] },
    colors: (t) => ({ top: t.top, mid: t.mid, hor: t.hor, sun1: t.sun1, sun2: t.sun2, mount: t.mount, rim: t.rim, floor: t.floor, grid: t.grid }),
    dyn: (d) => ({ u_rate: [gridRate(d)] }) });
const palm = (key, x, y, w, h, flip) => ({ key, kind: 'fx', fs: TS.PALM_FS, time: true, z: -150, x, y, w, h,
    params: { u_flip: [flip ? 1 : 0] }, colors: (t) => ({ ink: t.palm, rim: t.rim }) });

const chrome = (t, d) => (C.gearText(d) === 'R'
    ? { fill: '#ffd0d0', fill2: t.red, line: [t.red, 1], glow: [t.red, 0.6] }
    : { fill: t.cyan, fill2: t.neon, line: ['#12021f', 1], glow: [t.neon, 0.55] });
const neonTxt = (t) => ({ fill: '#ffffff', fill2: t.neon, glow: [t.neon, 0.6] });
const cyanTxt = (t) => ({ fill: '#ffffff', fill2: t.cyan, glow: [t.cyan, 0.45] });
const dimTxt = (t) => ({ fill: t.dim, glow: [t.neon, 0.2] });
const gearStyle = (t, d) => (C.gearText(d) === 'R'
    ? { fill: '#ffffff', fill2: t.red, line: ['#12021f', 0.9], glow: [t.red, 0.8] }
    : { fill: '#ffffff', fill2: t.neon, line: ['#12021f', 0.9], glow: [t.neon, 0.8] });

const kitFor = (o) => ({
    bg: sky,
    speed: (key, x, y, w, h) => F.fxText(key, x, y, w, h, (d) => C.speedText(o, d), chrome, { outline: 0.16, chrome: true, shine: 7 }),
    unit: (key, x, y, w, h) => F.fxText(key, x, y, w, h, C.speedUnit(o), dimTxt, {}, { tracking: 0.25 }),
    gear: (key, x, y, w, h) => F.fxText(key, x, y, w, h, C.gearText, gearStyle, { outline: 0.1 }),
    mode: (key, x, y, w, h, extra) => F.fxText(key, x, y, w, h, C.modeText, cyanTxt, {}, Object.assign({ tracking: 0.3 }, extra)),
    shift: (o, x, y, w, h, n) => F.shiftLights(o, x, y, w, h, n, (t) => ({ off: t.off, green: t.cyan, yellow: t.neon, red: t.red })),
    rpm: (o, x, y, w, h) => F.rpmBar(o, x, y, w, h, (t) => ({ track: t.track, fill0: t.cyan, fill1: t.neon, redc: t.red, tip: '#ffffff', tick: t.dim, num: t.num })),
    fuel: (o, x, y, w) => F.fuelBlock(o, x, y, w, {
        label: (key, x2, y2, w2, h2, txt, extra) => F.fxText(key, x2, y2, w2, h2, txt, dimTxt, {}, Object.assign({ tracking: 0.2 }, extra)),
        value: (key, x2, y2, w2, h2, txt, extra) => F.fxText(key, x2, y2, w2, h2, txt, neonTxt, {}, extra),
        bar: (t) => ({ track: t.track, fill0: t.cyan, fill1: t.cyan, redc: t.red, tip: '#ffffff', tick: t.dim, num: t.num }),
    }),
});

module.exports = {
    id: 'neon_drive',
    title: 'Neon Drive',
    font: 'neon',
    palette: pal,
    gearText: C.gearText,

    pieces(o) {
        const kit = kitFor(o);
        const other = F.arrange(o, kit);
        if (other) return other;
        return [
            sky('bg', 0, 0, 1920, 720),
            palm('palmL', 0, 286, 250, 360, false),
            palm('palmR', 1680, 300, 240, 346, true),
            kit.shift(o, 560, 196, 800, 36, 14),
            kit.rpm(o, 520, 240, 880, 30),
            F.fxText('title', 150, 160, 380, 42, 'NEON DRIVE', (t) => ({ fill: '#ffffff', fill2: t.sun1, glow: [t.neon, 0.7], line: [t.neon, 0.9] }),
                { outline: 0.08, shine: 5 }, { align: 0, tracking: 0.12 }),
            kit.gear('gear', 680, 296, 560, 124),
            kit.speed('speedDigits', 680, 430, 560, 190),
            kit.unit('speedUnit', 680, 620, 560, 26),
            kit.mode('mode', 760, 136, 400, 36, { align: 0.5 }),
        ].concat(kit.fuel(o, 150, 220, 300));
    },
};
