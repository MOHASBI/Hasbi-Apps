'use strict';
/**
 * layout_sunset_heat.js - "Sunset Heat": a crime-caper beach city at golden hour. The sun sinking into the sea,
 * its path shimmering on the swell, art-deco towers with windows lighting up, palms at the sides; in sport,
 * police lights flash red and blue in from the edges. A heat level of five stars fills as your speed climbs
 * (30, 50, 70, 90, 110 mph) and flashes when it's full. Big poster lettering (Anton, font_themes.js) in a sunset
 * gradient. Colours: golden hour (comfort), a red dusk with the sirens on (sport), a calm blue morning
 * (efficient). An original design: no game's name, logo, characters, map or artwork.
 */
const C = require('./layout_common');
const F = require('./layout_fx');
const TS = require('./shaders_themes');

const BASE = {
    land: '#2a2a38', road: '#8a8aa0', water: '#2a6fa8', ring: '#0b0b10', sweepc: '#7affc4',
    top: '#1c0b3a', mid: '#e8407a', hor: '#ffb347', sun: '#ffd27a', city: '#1a0b26', window: '#ffd98a',
    sea1: '#c2457a', sea2: '#0d1f3d', palm: '#14081f', rim: '#ff7aa8', siren: 0,
    hot: '#ff4f8b', warm: '#ffb347', text: '#ffffff', dim: '#ffd9e6', ink: '#1a0716', track: '#2a1030',
    red: '#ff2a3a', off: '#2a1530', green: '#ffb347', yellow: '#ff4f8b', num: '#ffffff', glow: '#ff4f8b', mode: 'COMFORT',
};
const PALETTES = {
    comfort: {},
    sport: { top: '#0e0420', mid: '#b0203a', hor: '#ff5a2a', sun: '#ff8a4a', sea1: '#8a1f3a', sea2: '#070f22',
        hot: '#ff2a3a', warm: '#ff8a2a', siren: 1, rim: '#ff5a5a', yellow: '#ff2a3a', mode: 'SPORT' },
    efficient: { top: '#2a6fd6', mid: '#7fc4ff', hor: '#ffe7b8', sun: '#fff4d0', city: '#22324f', window: '#cfe8ff',
        sea1: '#5fb8d8', sea2: '#0b4a6e', palm: '#0e2236', rim: '#a8e6ff', hot: '#16b5d8', warm: '#7fe0ff',
        glow: '#0b4a6e', ink: '#06233a', yellow: '#16b5d8', green: '#7fe0ff', land: '#3a4a5a', mode: 'EFFICIENT' },
};
const pal = (look) => Object.assign({}, BASE, PALETTES[look] || PALETTES.comfort);

/* the heat level: a star at each of 30, 50, 70, 90 and 110 mph */
const HEAT_KMH = [48, 80, 113, 145, 177];
const heat = (d) => (C.isNum(d.speed) ? HEAT_KMH.filter((k) => d.speed >= k).length : 0);

const coast = (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.COAST_FS, time: true, z: -210, x, y, w, h,
    params: { u_origin: [x, y] },
    colors: (t) => ({ top: t.top, mid: t.mid, hor: t.hor, sun: t.sun, city: t.city, window: t.window, sea1: t.sea1, sea2: t.sea2 }),
    dyn: (d, t) => ({ u_siren: [t.siren || 0] }) });
const palm = (key, x, y, w, h, flip) => ({ key, kind: 'fx', fs: TS.PALM_FS, time: true, z: -150, x, y, w, h,
    params: { u_flip: [flip ? 1 : 0] }, colors: (t) => ({ ink: t.palm, rim: t.rim }) });
const stars = (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.HEAT_FS, time: true, z: 20, x, y, w, h,
    colors: (t) => ({ on: '#ffffff', off: t.ink, line: t.ink }), dyn: (d) => ({ u_level: [heat(d)] }) });

/* the radar's streets: blocks a second, in steps of 20 km/h */
const radarRate = (d) => (C.isNum(d.speed) && d.speed > 3 ? Math.round(Math.min(d.speed, 200) / 20) * 0.12 + 0.08 : 0);
const radar = (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.RADAR_FS, time: true, z: -20, x, y, w, h,
    colors: (t) => ({ land: t.land, road: t.road, water: t.water, ring: t.ring, sweep: t.sweepc, me: '#ffffff', blip1: t.hot, blip2: '#4aa8ff' }),
    dyn: (d) => ({ u_rate: [radarRate(d)] }) });

/* the phone: it lights up with a message for a few seconds when the drive mode changes */
const PHONE_MS = 5000;
const phoneState = { last: null, at: 0 };
function phoneOn(d) {
    const m = String(C.modeText(d, { mode: '' }) || '');
    if (m !== phoneState.last) { if (phoneState.last !== null) phoneState.at = Date.now(); phoneState.last = m; }
    return Date.now() - phoneState.at < PHONE_MS;
}
const phoneMsg = (d, t) => {
    const m = String(C.modeText(d, t || { mode: '' }) || '').toUpperCase();
    if (/SPORT|XTRABOOST|MANUAL/.test(m)) return "Let's ride.";
    if (/ECO|EFFICIENT|ELECTRIC/.test(m)) return 'Saving fuel.';
    if (/COMFORT/.test(m)) return 'Easy cruising.';
    return 'Mode changed.';
};
const phone = (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.PHONE_FS, z: 15, x, y, w, h,
    colors: (t) => ({ body: '#0b0b10', screen1: t.top, screen2: t.mid, bubble: '#f4f4f8' }),
    dyn: (d) => ({ u_alpha: [phoneOn(d) ? 1 : 0] }) });
const onPhone = (style) => (t, d) => Object.assign(style(t, d), { alpha: phoneOn(d) ? 1 : 0 });

/* the title: the script face, and what it says in a chase */
const titleText = (d) => (C.gearText(d) === 'R' ? 'Busted!' : heat(d) >= 5 ? 'Max Heat!' : 'Sunset Heat');
const titleStyle = (t, d) => (C.gearText(d) === 'R'
    ? { fill: '#ff3a4a', fill2: '#3a7bff', line: ['#ffffff', 1], shadow: [t.ink, 0.6] }
    : { fill: t.warm, fill2: t.hot, line: [t.ink, 1], shadow: [t.ink, 0.5] });

const poster = (t, d) => (C.gearText(d) === 'R'
    ? { fill: '#ffffff', fill2: t.red, line: [t.ink, 1], shadow: [t.ink, 0.6] }
    : { fill: '#ffffff', fill2: t.warm, line: [t.ink, 1], shadow: [t.hot, 0.9] });
const plain = (t) => ({ fill: t.text, line: [t.ink, 0.9], shadow: [t.ink, 0.4] });
const label = (t) => ({ fill: t.dim, line: [t.ink, 0.8] });

const kitFor = (o) => ({
    bg: coast,
    speed: (key, x, y, w, h) => F.fxText(key, x, y, w, h, (d) => C.speedText(o, d), poster, { outline: 0.13, dx: 0.03, dy: 0.04 }),
    unit: (key, x, y, w, h) => F.fxText(key, x, y, w, h, C.speedUnit(o).toUpperCase(), label, { outline: 0.1 }, { tracking: 0.25 }),
    gear: (key, x, y, w, h) => F.fxText(key, x, y, w, h, C.gearText, poster, { outline: 0.12, dx: 0.03, dy: 0.04 }),
    mode: (key, x, y, w, h, extra) => F.fxText(key, x, y, w, h, C.modeText, (t) => ({ fill: '#ffffff', fill2: t.warm, line: [t.ink, 1] }),
        { outline: 0.1 }, Object.assign({ tracking: 0.2 }, extra)),
    shift: (oo, x, y, w, h, n) => F.shiftLights(oo, x, y, w, h, n, (t) => ({ off: t.off, green: t.green, yellow: t.yellow, red: t.red })),
    rpm: (oo, x, y, w, h) => F.rpmBar(oo, x, y, w, h, (t) => ({ track: t.track, fill0: t.warm, fill1: t.hot, redc: t.red, tip: '#ffffff', tick: t.dim, num: t.num }), 30),
    fuel: (oo, x, y, w) => F.fuelBlock(oo, x, y, w, {
        label: (key, x2, y2, w2, h2, txt, extra) => F.fxText(key, x2, y2, w2, h2, txt, label, { outline: 0.1 }, Object.assign({ tracking: 0.15 }, extra)),
        value: (key, x2, y2, w2, h2, txt, extra) => F.fxText(key, x2, y2, w2, h2, txt, plain, { outline: 0.1, dy: 0.04 }, extra),
        bar: (t) => ({ track: t.track, fill0: t.warm, fill1: t.warm, redc: t.red, tip: '#ffffff', tick: t.dim, num: t.num }),
    }),
});

module.exports = {
    id: 'sunset_heat',
    title: 'Sunset Heat',
    font: 'poster',
    palette: pal,
    gearText: C.gearText,
    heat,

    pieces(o) {
        const kit = kitFor(o);
        const other = F.arrange(o, kit);
        if (other) return other;
        return [
            coast('bg', 0, 0, 1920, 720),
            // the radar, bottom left
            radar('radar', 70, 390, 250, 250),
            palm('palmR', 1680, 380, 200, 266, true),
            kit.shift(o, 560, 196, 800, 36, 14),
            kit.rpm(o, 520, 240, 880, 30),
            F.fxText('title', 150, 136, 420, 74, titleText, titleStyle, { outline: 0.1, dx: 0.02, dy: 0.03, shine: 4 }, { align: 0, face: 'alt' }),
            kit.gear('gear', 680, 296, 560, 124),
            kit.speed('speedDigits', 680, 430, 560, 190),
            kit.unit('speedUnit', 680, 620, 560, 26),
            kit.mode('mode', 760, 132, 400, 44, { align: 0.5 }),
            // the heat level, right of the KOMBI's gear box
            F.fxText('heatLbl', 1690, 282, 210, 30, 'HEAT', label, { outline: 0.1 }, { align: 0, tracking: 0.2 }),
            stars('heat', 1686, 316, 220, 46),
            // the phone, over the right palm, while it has a message
            phone('phone', 1700, 384, 196, 256),
            F.fxText('phoneHead', 1716, 424, 164, 22, 'NEW MESSAGE', onPhone((t) => ({ fill: '#ffffff' })), {}, { tracking: 0.12 }),
            F.fxText('phoneLbl', 1730, 492, 136, 22, 'Drive mode', onPhone(() => ({ fill: '#3a3a48' }))),
            F.fxText('phoneMode', 1730, 518, 136, 44, C.modeText, onPhone((t) => ({ fill: t.hot, fill2: t.warm }))),
            F.fxText('phoneMsg', 1730, 566, 136, 24, phoneMsg, onPhone(() => ({ fill: '#1a1a22' }))),
        ].concat(kit.fuel(o, 150, 220, 300));
    },
};
