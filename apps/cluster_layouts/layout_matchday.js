'use strict';
/**
 * layout_matchday.js - "Matchday": a night match under the floodlights. The stands packed with a crowd in the
 * teams' colours (camera flashes and a wave running round, more of both as the revs rise), advertising boards
 * running, the pitch in perspective with its stripes and centre circle. The speed in big broadcast figures
 * over the centre circle, the gear as the number on a football shirt, a ball that rolls with your speed (and
 * keeps itself up in sport), the drive mode on the stadium's LED board. Condensed sports lettering (Teko,
 * font_themes.js). Colours: the home kit (comfort), the away kit (sport), green and gold (efficient).
 * An original design: no club, league or player names, crests or kits.
 */
const C = require('./layout_common');
const F = require('./layout_fx');
const TS = require('./shaders_themes');

const BASE = {
    sky0: '#01030a', sky1: '#0a1730', stand: '#0c0f18', team1: '#1f5fff', team2: '#f2f4ff',
    grass1: '#1d6a2a', grass2: '#258036', lines: '#eef7ee', light: '#fff4d6',
    shirt: '#1f5fff', shirtAlt: '#ffffff', trim: '#ffffff', stripes: 0, number: '#ffffff', numberLine: '#0a1f66',
    text: '#ffffff', dim: '#cfe0cf', ink: '#051a0b', track: '#0c2414', red: '#ff3030', off: '#0e1a12',
    green: '#38e070', yellow: '#ffd23e', num: '#ffffff', glow: '#9fffbf', accent: '#1f5fff',
    ledOn: '#ffb020', ledOff: '#1e1608', board: '#07080a', mode: 'COMFORT',
};
const PALETTES = {
    comfort: {},
    sport: { team1: '#e01e2a', team2: '#111318', shirt: '#e01e2a', shirtAlt: '#ffffff', trim: '#111318', stripes: 3,
        numberLine: '#5a0008', accent: '#e01e2a', ledOn: '#ff3a2a', mode: 'SPORT' },
    efficient: { team1: '#14a84a', team2: '#ffd23e', shirt: '#ffd23e', shirtAlt: '#14a84a', trim: '#14a84a', stripes: 0,
        number: '#0d4a22', numberLine: '#ffffff', accent: '#14a84a', ledOn: '#7dff6a', mode: 'EFFICIENT' },
};
const pal = (look) => Object.assign({}, BASE, PALETTES[look] || PALETTES.comfort);

const hype = (o, d) => F.step(F.revFrac(o, d), 5);
/* the ball's turns a second, in steps (a change of step turns it on a little: few) */
const spin = (d) => (C.isNum(d.speed) && d.speed > 3 ? Math.round(Math.min(d.speed, 200) / 25) * 0.35 + 0.2 : 0);

const stadium = (o) => (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.PITCH_FS, time: true, z: -210, x, y, w, h,
    params: { u_origin: [x, y] },
    colors: (t) => ({ sky0: t.sky0, sky1: t.sky1, stand: t.stand, team1: t.team1, team2: t.team2, grass1: t.grass1, grass2: t.grass2, lines: t.lines, light: t.light }),
    dyn: (d) => ({ u_hype: [hype(o, d)] }) });
const ball = (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.BALL_FS, time: true, z: -20, x, y, w, h,
    colors: () => ({ white: '#f4f4f0', black: '#16161a', shadowc: '#000000' }),
    dyn: (d) => ({ u_spin: [spin(d)], u_bounce: [F.sporty(d) ? 1 : 0] }) });
const shirt = (key, x, y, w, h) => ({ key, kind: 'fx', fs: TS.SHIRT_FS, time: true, z: -30, x, y, w, h,
    colors: (t) => ({ main: t.shirt, alt: t.shirtAlt, trim: t.trim }), dyn: (d, t) => ({ u_stripes: [t.stripes || 0] }) });

const broadcast = (t, d) => (C.gearText(d) === 'R'
    ? { fill: '#ffffff', fill2: '#ffd0d0', line: ['#000000', 0.9], shadow: [t.red, 0.9], glow: ['#000000', 0.3] }
    : { fill: '#ffffff', fill2: '#e8eef8', line: ['#000000', 0.85], shadow: [t.accent, 0.9], glow: ['#000000', 0.35] });
const plain = (t) => ({ fill: t.text, line: ['#000000', 0.7], glow: ['#000000', 0.4] });
const label = (t) => ({ fill: t.dim, line: ['#000000', 0.6], glow: ['#000000', 0.3] });
const number = (t, d) => ({ fill: t.number, line: [t.numberLine, 1], shadow: ['#000000', 0.35],
    alpha: 1, fill2: C.gearText(d) === 'R' ? t.red : t.number });
const led = (t) => ({ on: t.ledOn, off: t.ledOff, board: t.board });

const kitFor = (o) => ({
    bg: stadium(o),
    speed: (key, x, y, w, h) => F.fxText(key, x, y, w, h, (d) => C.speedText(o, d), broadcast, { outline: 0.13, dx: 0.035, dy: 0.04 }),
    unit: (key, x, y, w, h) => F.fxText(key, x, y, w, h, C.speedUnit(o).toUpperCase(), label, { outline: 0.1 }, { tracking: 0.3 }),
    gear: (key, x, y, w, h) => F.fxText(key, x, y, w, h, C.gearText, broadcast, { outline: 0.12, dx: 0.03, dy: 0.04 }),
    mode: (key, x, y, w, h, extra) => F.fxText(key, x, y, w, h, C.modeText, plain, { outline: 0.1 }, Object.assign({ tracking: 0.2 }, extra)),
    shift: (oo, x, y, w, h, n) => F.shiftLights(oo, x, y, w, h, n, (t) => ({ off: t.off, green: t.green, yellow: t.yellow, red: t.red }), true),
    rpm: (oo, x, y, w, h) => F.rpmBar(oo, x, y, w, h, (t) => ({ track: t.track, fill0: t.team2, fill1: t.accent, redc: t.red, tip: '#ffffff', tick: t.dim, num: t.num }), 24),
    fuel: (oo, x, y, w) => F.fuelBlock(oo, x, y, w, {
        label: (key, x2, y2, w2, h2, txt, extra) => F.fxText(key, x2, y2, w2, h2, txt, label, { outline: 0.1 }, Object.assign({ tracking: 0.2 }, extra)),
        value: (key, x2, y2, w2, h2, txt, extra) => F.fxText(key, x2, y2, w2, h2, txt, plain, { outline: 0.1 }, extra),
        bar: (t) => ({ track: t.track, fill0: t.green, fill1: t.green, redc: t.red, tip: '#ffffff', tick: t.dim, num: t.num }),
    }),
});

module.exports = {
    id: 'matchday',
    title: 'Matchday',
    font: 'stadium',
    palette: pal,
    gearText: C.gearText,

    pieces(o) {
        const kit = kitFor(o);
        const other = F.arrange(o, kit);
        if (other) return other;
        return [
            kit.bg('bg', 0, 0, 1920, 720),
            kit.shift(o, 560, 196, 800, 36, 12),
            kit.rpm(o, 520, 240, 880, 30),
            // the drive mode on the stadium's LED board, top centre below the camera cowl
            F.dotText('mode', 780, 132, 360, 54, C.modeText, led, 5, { tracking: 0.12 }),
            // the gear: the number on the shirt
            shirt('shirt', 60, 232, 300, 300),
            F.fxText('gear', 120, 318, 180, 150, C.gearText, number, { outline: 0.12, dy: 0.02 }),
            kit.speed('speedDigits', 660, 428, 600, 192),
            kit.unit('speedUnit', 660, 616, 600, 30),
            ball('ball', 1700, 430, 170, 216),
            // a dark broadcast card behind the fuel, over the crowd
            { key: 'fuelCard', kind: 'panel', x: 1672, y: 272, w: 236, h: 140, params: { u_box: [10, 1.5, 0.3, 0.82] },
                colors: (t) => ({ top: '#0b1220', bottom: '#05080f', border: t.accent }) },
        ].concat(kit.fuel(o, 1690, 284, 200));
    },
};
