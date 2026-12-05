'use strict';
/**
 * layout_hyper_mode.js - "Hyper Mode": a page from a shonen manga at its big moment. Screentone paper cut into
 * slanted panels, focus lines rushing in towards the speed (more of them, closer, redrawn faster, the harder
 * you drive), an aura flaring behind it in sport. The speed in thick comic lettering with an ink outline and a
 * coloured shadow, the gear in a shaking starburst, sound effects that shout when you rev (VROOOM!!), go fast
 * (ZOOOM!) or reverse (WHOA!?), the revs as a POWER LEVEL. Comic lettering (Bangers, font_themes.js).
 * Colours: hero yellow (comfort), red-hot (sport), cool blue (efficient). An original design: no series,
 * character or artwork from any manga or anime.
 */
const C = require('./layout_common');
const F = require('./layout_fx');
const TS = require('./shaders_themes');

const BASE = {
    paper: '#fff8e7', tone: '#3a3a40', ink: '#101014', aurac: '#ffd23e', auraBase: 0.25,
    fill: '#ffffff', accent: '#ff3b30', burst: '#ffe14d', burstShadow: '#ff3b30',
    text: '#101014', dim: '#4a4a55', track: '#d9d2c0', red: '#ff2020', off: '#ccc4b0',
    green: '#ffb000', yellow: '#ff7a00', num: '#101014', glow: '#ffffff', mode: 'COMFORT',
};
const PALETTES = {
    comfort: {},
    sport: { paper: '#fff0e0', tone: '#4a1a14', aurac: '#ff4a1a', auraBase: 1, accent: '#ff2020', burst: '#ffcf33',
        burstShadow: '#c80000', green: '#ff7a00', yellow: '#ff3b00', mode: 'SPORT' },
    efficient: { paper: '#eef7ff', tone: '#1c2c40', aurac: '#3ad1ff', auraBase: 0.15, accent: '#1e88ff', burst: '#bff0ff',
        burstShadow: '#1e88ff', green: '#2fd0ff', yellow: '#1e88ff', mode: 'EFFICIENT' },
};
const pal = (look) => Object.assign({}, BASE, PALETTES[look] || PALETTES.comfort);

/* how hard you are going: the speed and the revs together, in steps */
const power = (o, d) => F.step(F.speedFrac(d) * 0.55 + F.revFrac(o, d) * 0.45, 6);

const page = (o) => (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.MANGA_FS, time: true, z: -210, x, y, w, h,
    params: { u_origin: [x, y] },
    colors: (t) => ({ paper: t.paper, tone: t.tone, ink: t.ink, aurac: t.aurac }),
    dyn: (d, t) => ({ u_power: [power(o, d)], u_aura: [Math.min(1, t.auraBase + (F.sporty(d) ? 0.6 : 0) + F.step(F.revFrac(o, d), 4) * 0.4)] }) });
const burst = (o, key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.BURST_FS, time: true, z: -40, x, y, w, h,
    colors: (t) => ({ fill: t.burst, line: t.ink, shadowc: t.burstShadow }),
    dyn: (d) => ({ u_shake: [F.step(F.revFrac(o, d), 4)] }) });

const comic = (t, d) => ({ fill: t.fill, fill2: C.gearText(d) === 'R' ? '#ffd6d6' : '#f2f2f2', line: [t.ink, 1], shadow: [t.accent, 1] });
const inkTxt = (t) => ({ fill: t.ink, glow: ['#ffffff', 0.5] });
const labelTxt = (t) => ({ fill: t.ink, line: ['#ffffff', 0.9] });
/* the sound effect: what it shouts, and only while it has something to shout */
const sfx = (o) => (d) => {
    if (C.gearText(d) === 'R') return 'WHOA!?';
    if (C.isNum(d.rpm) && d.rpm >= C.rpmScale(o).red * 1000 - 800) return 'VROOOM!!';
    if (C.isNum(d.speed) && d.speed >= 110) return 'ZOOOM!';
    return '';
};

const kitFor = (o) => ({
    bg: page(o),
    speed: (key, x, y, w, h) => F.fxText(key, x, y, w, h, (d) => C.speedText(o, d), comic, { outline: 0.22, dx: 0.045, dy: 0.05 }),
    unit: (key, x, y, w, h) => F.fxText(key, x, y, w, h, C.speedUnit(o).toUpperCase(), labelTxt, { outline: 0.12 }, { tracking: 0.2 }),
    gear: (key, x, y, w, h) => F.fxText(key, x, y, w, h, C.gearText, comic, { outline: 0.2, dx: 0.04, dy: 0.05 }),
    mode: (key, x, y, w, h, extra) => F.fxText(key, x, y, w, h, C.modeText, (t) => ({ fill: t.accent, line: [t.ink, 1], shadow: [t.ink, 0.35] }),
        { outline: 0.14, dx: 0.03, dy: 0.04 }, Object.assign({ tracking: 0.12 }, extra)),
    shift: (oo, x, y, w, h, n) => F.shiftLights(oo, x, y, w, h, n, (t) => ({ off: t.off, green: t.green, yellow: t.yellow, red: t.red })),
    rpm: (oo, x, y, w, h) => F.rpmBar(oo, x, y, w, h, (t) => ({ track: t.track, fill0: t.green, fill1: t.accent, redc: t.red, tip: t.ink, tick: t.dim, num: t.num }), 28),
    fuel: (oo, x, y, w) => F.fuelBlock(oo, x, y, w, {
        label: (key, x2, y2, w2, h2, txt, extra) => F.fxText(key, x2, y2, w2, h2, txt, labelTxt, { outline: 0.12 }, Object.assign({ tracking: 0.1 }, extra)),
        value: (key, x2, y2, w2, h2, txt, extra) => F.fxText(key, x2, y2, w2, h2, txt, comic, { outline: 0.18, dx: 0.03, dy: 0.04 }, extra),
        bar: (t) => ({ track: t.track, fill0: t.accent, fill1: t.accent, redc: t.red, tip: t.ink, tick: t.dim, num: t.num }),
        fuelWord: 'STAMINA',
    }),
});

module.exports = {
    id: 'hyper_mode',
    title: 'Hyper Mode',
    font: 'comic',
    palette: pal,
    gearText: C.gearText,
    lyricStyle: (t) => ({ fill: t.ink, line: ['#ffffff', 1], glow: ['#ffffff', 0.4] }),

    pieces(o) {
        const kit = kitFor(o);
        const other = F.arrange(o, kit);
        if (other) return other;
        return [
            kit.bg('bg', 0, 0, 1920, 720),
            kit.shift(o, 560, 196, 800, 36, 14),
            kit.rpm(o, 520, 240, 880, 30),
            kit.mode('mode', 760, 132, 400, 46, { align: 0.5 }),
            // the gear in its starburst, in the left panel
            burst(o, 'burst', 40, 300, 380, 300),
            kit.gear('gear', 120, 362, 220, 170),
            kit.speed('speedDigits', 640, 428, 640, 192),
            kit.unit('speedUnit', 680, 618, 560, 28),
            // the sound effect, top left
            F.fxText('sfx', 60, 196, 440, 80, sfx(o), (t, d) => ({ fill: t.burst, fill2: t.accent, line: [t.ink, 1], shadow: [t.ink, 0.5], alpha: sfx(o)(d) ? 1 : 0 }),
                { outline: 0.2, dx: 0.04, dy: 0.05 }, { align: 0 }),
        ].concat(kit.fuel(o, 1690, 280, 200), [
            // the revs as a power level, right of the KOMBI's gear box and below the fuel
            F.fxText('powerLbl', 1690, 474, 210, 30, 'POWER LEVEL', labelTxt, { outline: 0.12 }, { align: 0, tracking: 0.06 }),
            F.fxText('power', 1690, 508, 210, 80, (d) => (C.isNum(d.rpm) ? String(Math.round(d.rpm)) : '--'), comic, { outline: 0.2, dx: 0.04, dy: 0.05 }, { align: 0 }),
        ]);
    },
};
