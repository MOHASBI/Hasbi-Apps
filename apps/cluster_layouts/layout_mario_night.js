'use strict';
/**
 * layout_mario_night.js - "Mario Night": a Mario-inspired cluster under a sky that follows the time of day
 * and the weather (shaders.js NIGHT_FS, animated on the cluster's own clock). At night: a deep blue sky full
 * of twinkling stars, big gold power-up stars pulsing and a crescent moon. At dawn and dusk: orange and pink
 * skies, the sun low. By day: a bright blue sky, the sun high, white clouds. (Overcast when the light sensor
 * says dark by day, and rain, are built but switched off: WEATHER.) Green pipes frame a huge
 * speed, a gold coin bar for the fuel, a star that lights up at the red line and the gear in a gold block.
 * An original design: no Nintendo art, sprites or character images, only shapes and text drawn by the engine.
 *
 * The sky's inputs (data): the local time (clock.js, with Settings > Time zone), lightNight (the light
 * sensor, data.js), rain 0..1 (not wired yet: the car's wiper or rain signal, once found on the app's
 * Weather and light page, goes in data.js as d.rain). skyHour overrides the time (previews).
 */
const C = require('./layout_common');
const clock = require('./clock');

const BASE = {
    skyTop: '#04061a', skyBottom: '#1a2a6e', star: '#ffffff', moon: '#fff4c2',
    cloud: '#1f2753', cloudHi: '#36427e', ground: '#137a30',
    pipeTop: '#2fd465', pipeBottom: '#0f7a28', pipeEdge: '#8ff0a0',
    text: '#ffffff', dim: '#aebcff', track: '#131a2e', red: '#e52521', blue: '#2b6bff',
    gold: '#ffd23e', goldDark: '#c78d05', gearBorder: '#fff3b0', ink: '#7a4a00',
    green: '#2fd465', yellow: '#ffc400', off: '#171a21', num: '#ffffff', tip: '#ffffff', ev: '#4ab4ff',
    starHot: '#ffd23e', starDim: '#5a5340',
};
const PALETTES = {
    comfort: { accent: '#e52521', glow: '#ff2a1f', mode: 'COMFORT' },
    // sport: a red-purple dusk low in the sky
    sport: { accent: '#ff2a1f', glow: '#ff2a1f', skyTop: '#0a0418', skyBottom: '#4a1648', mode: 'SPORT' },
    // efficient: a calm teal night
    efficient: { accent: '#ffd23e', glow: '#ffd23e', skyTop: '#02101a', skyBottom: '#0d4a5e', mode: 'EFFICIENT' },
};
const pal = (lookId) => Object.assign({}, BASE, PALETTES[lookId] || PALETTES.comfort);

/* ---------- the sky by the time of day and the weather ---------- */

/* sunrise and sunset are worked out for this latitude (about London; within ~20 minutes across the UK and
 * northern Europe), with the sun due south at 12:00, or 13:00 in summer time */
const LATITUDE = 51.5;
/* the weather (rain, and overcast when the light sensor says dark by day): off, the sky follows the time of
 * day only (sunrise, day, sunset, night) */
const WEATHER = false;
/* the green pipes round the speed and the green ground strips along the bottom: off for now (set to true to
 * bring them back) */
const PIPES = false;
const GROUND = false;
/* the sky's colours, top and bottom: the night's come from the look (BASE / PALETTES) */
const SKY = {
    day: ['#2a64d8', '#8cc0ff'], dawn: ['#33397f', '#ffa060'], dusk: ['#331a66', '#ff6a4a'],
    overcast: ['#4a5262', '#7d8797'], rainDay: ['#3b4352', '#5e6879'], rainNight: ['#05070e', '#161c2b'],
};
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mixHex = (a, b, f) => '#' + hex(a).map((v, i) => ('0' + Math.round(v + (hex(b)[i] - v) * Math.max(0, Math.min(1, f))).toString(16)).slice(-2)).join('');
const smooth = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const r2 = (v) => Math.round(v * 100) / 100;

/** Today's sunrise and sunset, in local hours. */
function sunTimes(now) {
    const d = new Date(now), doy = Math.floor((now - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
    const decl = 23.44 * Math.PI / 180 * Math.sin(2 * Math.PI * (284 + doy) / 365);
    const cosH = -Math.tan(LATITUDE * Math.PI / 180) * Math.tan(decl);
    const half = Math.acos(Math.max(-1, Math.min(1, cosH))) * 180 / Math.PI / 15;
    const noon = 12 + (clock.dstNow(now) ? 1 : 0);
    return { rise: noon - half, set: noon + half };
}

let memo = { key: null, v: null };
/**
 * The sky now: its colours, the shader's mood (night, sun, rain, overcast) and the sun's place. Changes a few
 * times an hour (by the minute), so what is sent changes as rarely.
 */
function sky(t, d) {
    const now = Date.now();
    const hour = C.isNum(d.skyHour) ? d.skyHour : ((l) => l.h + l.m / 60)(clock.local(now));
    /* the weather is switched off for now (WEATHER): no rain signal is known on the car yet, and the light
     * sensor's overcast alone read as rain without its drops. To bring it back, set WEATHER to true. */
    // const rain = C.isNum(d.rain) ? Math.max(0, Math.min(1, d.rain)) : 0;
    // const dark = d.lightNight === true;
    const rain = WEATHER && C.isNum(d.rain) ? Math.max(0, Math.min(1, d.rain)) : 0;
    const dark = WEATHER && d.lightNight === true;
    const key = [t.skyTop, t.skyBottom, Math.round(hour * 60), r2(rain), dark, new Date(now).getUTCDate()].join();
    if (memo.key === key) return memo.v;
    const st = sunTimes(now);
    const day = smooth(st.rise - 0.6, st.rise + 0.6, hour) * (1 - smooth(st.set - 0.6, st.set + 0.6, hour));
    const warmM = Math.exp(-Math.pow((hour - st.rise) / 0.75, 2)), warmE = Math.exp(-Math.pow((hour - st.set) / 0.75, 2));
    // the light sensor saying dark in full daylight: overcast (at dusk it says so anyway)
    const gloom = dark ? smooth(0.5, 0.9, day) : 0;
    const blend = (i) => {
        let c = mixHex([t.skyTop, t.skyBottom][i], SKY.day[i], day);
        c = warmM > warmE ? mixHex(c, SKY.dawn[i], warmM * 0.85) : mixHex(c, SKY.dusk[i], warmE * 0.85);
        c = mixHex(c, SKY.overcast[i], gloom * 0.85);
        return mixHex(c, mixHex(SKY.rainNight[i], SKY.rainDay[i], day), rain * 0.8);
    };
    const f = Math.max(0, Math.min(1, (hour - st.rise) / (st.set - st.rise))), arc = Math.sin(Math.PI * f);
    const grey = Math.max(rain, gloom);
    memo = { key, v: {
        top: blend(0), bottom: blend(1),
        mood: [r2((1 - day) * (1 - 0.85 * rain)), r2(day * (1 - gloom) * (1 - rain)), r2(rain), r2(Math.max(gloom * 0.9, rain * 0.85))],
        // the sun top right (the moon's top left, so the two never overlap at dawn and dusk): rising from behind
        // the cloud there in the morning, higher at midday, clear of the cowl over the top middle
        sun: [1610, Math.round(165 - 70 * arc), 40],
        sunc: mixHex('#ff8a3d', '#ffe14d', Math.sqrt(arc)),
        overc: mixHex('#1c2333', '#9aa3b2', day), rainc: mixHex('#6f7fa8', '#e6eeff', day),
        cloud: mixHex(mixHex(t.cloud, '#cfe2fb', day), '#6c7586', grey * 0.8),
        cloudHi: mixHex(mixHex(t.cloudHi, '#ffffff', day), '#8a93a3', grey * 0.8),
        cloudRim: mixHex(mixHex('#1a2250', '#9cc0ec', day), '#4a5262', grey * 0.8),
        ground: mixHex(t.ground, '#1faa3d', day), dim: mixHex(t.dim, '#f2f5ff', day),
        sunrise: st.rise, sunset: st.set,
    } };
    return memo.v;
}

const white = (t) => ({ color: [t.text, 1], glow: [t.glow, 0.12] });
const lbl = (t, d) => ({ color: [sky(t, d).dim, 1], glow: [t.glow, 0] });
const acc = (t) => ({ color: [t.accent, 1], glow: [t.glow, 0.35] });
const rpmColours = (t) => ({ track: t.track, fill0: t.gold, fill1: t.accent, redc: t.red, tip: t.accent, tick: t.dim, num: t.num });
const fuelColours = (t) => ({ track: t.track, fill0: t.gold, fill1: t.gold, redc: t.red, tip: t.gold, tick: t.dim, num: t.num });
const pipeColours = (t) => ({ top: t.pipeTop, bottom: t.pipeBottom, border: t.pipeEdge });
const gearCardColours = (t) => ({ top: t.gold, bottom: t.goldDark, border: t.gearBorder });
const gearC = (t) => ({ color: [t.red, 1], glow: ['#ffffff', 0.35] });
const gearQ = (t) => ({ color: [t.ink, 1], glow: [t.gold, 0] });
/* the gold title, over the night sky */
const titleGold = (t) => ({ color: [t.gold, 1], glow: ['#ffffff', 0.35] });
/* white text for the readings that sit on the green ground strip */
const groundTxt = (t) => ({ color: [t.text, 1], glow: [t.glow, 0] });

/** The shift lights: chunky blocks, green, then gold, then red, all flashing red near the red line. */
function shiftLights(o, x, y, w, h, count) {
    const red = C.rpmScale(o).red * 1000, from = red - 2500, at = red - 300;
    return {
        key: 'shift', kind: 'leds', x, y, w, h, max: 1,
        value: (d) => (C.isNum(d.rpm) ? Math.max(0, Math.min(1, (d.rpm - from) / (at - from))) : 0),
        params: { u_count: [count], u_soft: [0], u_shape: [1] },
        dyn: (d) => ({ u_flash: [C.isNum(d.rpm) && d.rpm >= at ? 1 : 0] }),
        colors: (t) => ({ off: t.off, green: t.green, yellow: t.yellow, red: t.red }),
    };
}
/** The segmented rev bar, red from the red line. */
function rpmBar(o, x, y, w, h) {
    const r = C.rpmScale(o);
    return { key: 'rpmBar', kind: 'band', x, y, w, h,
        params: { u_geo: [4, h / 2, 0, Math.max(4, h - 6)], u_span: [0, 0, 32, 0.3], u_marks: [0, 0, 0, 0], u_red: [r.red / r.max], u_soft: [1] },
        colors: rpmColours, value: (d) => (C.isNum(d.rpm) ? d.rpm / 1000 / r.max : 0), max: 1, sweep: true };
}
/** The star at the red line: dim until the revs near it, then gold. */
function star(o, x, y, size) {
    return { key: 'star', kind: 'star', x, y, w: size, h: size,
        colors: (t, d) => ({ color: [C.isNum(d.rpm) && d.rpm >= (o.redline || 7000) - 300 ? t.starHot : t.starDim, 1] }) };
}
/**
 * The gear display: one dark rounded screen wrapped round the KOMBI's own black box (layout_common.GEARBOX_HOLE,
 * about x 1490-1652, y 271-442, drawn by the cluster above everything an app draws, so it can't be covered or
 * filled), in the bracket's own near-black, so the box reads as part of the display instead of a hole beside it.
 * The gear sits in the screen right of the box: a big white letter with a soft glow (red in reverse), GEAR
 * under it and a thin gold line. (The old gold block: gearBlockOld, kept for now.)
 */
const SCREEN = { x: 1452, y: 268, w: 448, h: 200 };
const screenColours = (t) => ({ top: '#1c1c26', bottom: '#101016', border: '#34333f' });
const gearWhite = (t, d) => (C.gearText(d) === 'R' ? { color: [t.red, 1], glow: [t.red, 0.5] } : { color: ['#ffffff', 1], glow: [t.gold, 0.28] });
function gearBlock(o) {
    // with the map: from the map's right edge (the map runs under the box's left end)
    const left = o && o.centre === 'map' ? C.MAP.x + C.MAP.w : SCREEN.x;
    const S = Object.assign({}, SCREEN, { x: left, w: SCREEN.x + SCREEN.w - left }), gx = 1668, gw = S.x + S.w - gx - 10;
    return [
        { key: 'bgGearScreen', kind: 'panel', x: S.x, y: S.y, w: S.w, h: S.h, params: { u_box: [20, 1.5, 0.12, 1] }, colors: screenColours },
        C.text('gear', gx, S.y + 18, gw, 132, C.gearText, gearWhite),
        { key: 'gearLine', kind: 'flat', z: 10, x: gx + Math.round(gw * 0.3), y: S.y + 156, w: Math.round(gw * 0.4), h: 2, colors: (t) => ({ color: [t.gold, 0.8] }) },
        C.text('gearLbl', gx, S.y + 164, gw, 22, 'GEAR', lbl, { tracking: 0.25 }),
    ];
}
/** The old gold gear block, with a ? in the corner. */
function gearBlockOld(x, y, w, h) {
    return [
        { key: 'gearCard', kind: 'panel', x, y, w, h, params: { u_box: [14, 2, 0.4, 1] }, colors: gearCardColours },
        C.text('gear', x, y + 12, w, h - 60, C.gearText, gearC),
        C.text('gearQ', x + 10, y + 8, 28, 28, '?', gearQ),
        C.text('gearLbl', x, y + h - 44, w, 24, 'GEAR', lbl, { tracking: 0.2 }),
    ];
}
/**
 * The sky over a rectangle of the panel. Every piece of one sky shares the panel's coordinates (u_origin), so
 * the stars, the sun and the moon line up across them.
 */
const MOON = [300, 100, 38];
const night = (key, x, y, w, h) => ({ key, kind: 'night', x, y, w, h, params: { u_origin: [x, y], u_moon: MOON },
    colors: (t, d) => { const s = sky(t, d); return { top: s.top, bottom: s.bottom, star: t.star, gold: t.gold, moonc: t.moon, sunc: s.sunc, overc: s.overc, rainc: s.rainc }; },
    dyn: (d, t) => { const s = sky(t, d); return { u_mood: s.mood, u_sun: s.sun }; } });
/** A puffy cloud (shaders.js CLOUD_FS), w wide and w / 2.2 high, drifting a little: white by day, dim blue
 * at night (grey in the rain, with the weather on). */
function cloud(n, x, y, w) {
    return [{ key: 'cloud' + n, kind: 'cloud', x, y, w, h: Math.round(w / 2.2), params: { u_seed: [n * 3.7] },
        colors: (t, d) => { const s = sky(t, d); return { body: s.cloudHi, shade: s.cloud, rim: s.cloudRim }; } }];
}
const ground = (t, d) => sky(t, d).ground;
/** A green pipe: a lip over a column, framing the speed. */
function pipe(n, x, y, w, h) {
    return [
        { key: 'pipeLip' + n, kind: 'panel', x: x - 12, y, w: w + 24, h: 48, params: { u_box: [8, 2, 0.5, 1] }, colors: pipeColours },
        { key: 'pipe' + n, kind: 'panel', x, y: y + 48, w, h: h - 48, params: { u_box: [4, 2, 0.3, 1] }, colors: pipeColours },
    ];
}
/** Fuel: a gold coin block, the range in big digits over a gold segmented bar. */
function fuelBlock(o, x, y, w) {
    return [
        { key: 'coin', kind: 'panel', x, y, w: 36, h: 36, params: { u_box: [6, 2, 0.5, 1] }, colors: gearCardColours },
        C.text('fuelLbl', x + 48, y + 4, w - 48, 28, 'FUEL', lbl, { align: 0, tracking: 0.12 }),
        C.text('fuel', x, y + 44, w, 44, (d) => C.distText(o, d.frange), white, { align: 0 }),
        C.bar('fuelBar', x, y + 88, w, 20, (d) => (C.isNum(d.fuelPct) ? d.fuelPct / 100 : 0), fuelColours, 10),
    ];
}
/** A temperature: label over the value. */
function tempTile(key, label, x, y, w, value) {
    return [
        C.text(key + 'Lbl', x, y, w, 24, label, lbl, { align: 0, tracking: 0.12 }),
        C.text(key, x, y + 28, w, 44, value, white, { align: 0 }),
    ];
}
/** Boost on a petrol car, power on a plug-in hybrid. */
function boostTile(o, x, y, w) {
    const engine = C.engineFocus(o);
    return [
        C.text('boostLbl', x, y, w, 24, engine ? 'BOOST' : 'POWER', lbl, { align: 0, tracking: 0.12 }),
        C.text('boost', x, y + 28, w, 44, engine ? (d) => C.boostText(o, d) : (d) => C.kwText(d), white, { align: 0 }),
    ];
}

module.exports = {
    id: 'mario_night',
    title: 'Mario Night',
    palette: pal,
    sky,
    weather: WEATHER,
    gearText: C.gearText,

    pieces(o) {
        const centre = o.centre || 'info';
        const speedC = (t) => ({ color: [t.text, 1], glow: [t.glow, 0.45] });

        if (centre === 'map') {
            // the map in the middle: the speed left of it, the gear right, the rev bar and star under it
            const bot = C.MAP.y + C.MAP.h;
            return C.aroundMap().map((r, i) => night('bg' + i, r.x, r.y, r.w, r.h)).concat(
                [
                    // C.flat('bgGround', 0, 600, 1920, 52, ground),   (GROUND)
                    ...(GROUND ? [C.flat('bgGround', 0, 600, 1920, 52, ground)] : []),
                    C.text('speedDigits', 30, 210, 370, 150, (d) => C.speedText(o, d), speedC),
                    C.text('speedUnit', 30, 362, 370, 26, C.speedUnit(o), lbl, { tracking: 0.1 }),
                    star(o, 1370, bot + 6, 44),
                ],
                gearBlock(o),
                [rpmBar(o, 560, bot + 10, 800, 28)],
                fuelBlock(o, 1670, 480, 220),
                tempTile('oil', 'OIL', 30, 420, 180, (d) => C.tempText(o, d.oil)),
                tempTile('coolant', 'COOLANT', 30, 520, 180, (d) => C.tempText(o, d.coolant)),
                [
                    C.text('clock', 30, bot + 10, 150, 30, C.clock, white, { align: 0 }),
                    C.text('outside', 190, bot + 10, 150, 30, (d) => C.outsideText(o, d.outside), groundTxt, { align: 0 }),
                    C.text('mode', 1670, bot, 220, 26, C.modeText, groundTxt, { align: 0, tracking: 0.2 }),
                ],
            );
        }
        if (centre === 'stock') {
            // the stock centre (x 566-1104) left alone: the speed left of it, the gear and readings right
            return [night('bgL', 0, 0, 566, 720), night('bgR', 1104, 0, 816, 720)].concat(
                [
                    shiftLights(o, 130, 160, 390, 36, 10),
                    rpmBar(o, 60, 200, 460, 28),
                    star(o, 520, 196, 40),
                    C.text('marioTitle', 60, 240, 280, 34, 'MARIO', titleGold, { align: 0, tracking: 0.25 }),
                    C.text('speedDigits', 60, 330, 460, 170, (d) => C.speedText(o, d), speedC),
                    C.text('speedUnit', 60, 502, 460, 26, C.speedUnit(o), lbl, { tracking: 0.1 }),
                    C.text('clock', 60, 560, 180, 30, C.clock, white, { align: 0 }),
                    C.text('outside', 260, 560, 180, 30, (d) => C.outsideText(o, d.outside), groundTxt, { align: 0 }),
                    C.text('mode', 60, 610, 300, 26, C.modeText, groundTxt, { align: 0, tracking: 0.2 }),
                ],
                gearBlock(o),
                fuelBlock(o, 1120, 200, 260),
                tempTile('oil', 'OIL', 1120, 470, 130, (d) => C.tempText(o, d.oil)),
                tempTile('coolant', 'COOLANT', 1260, 470, 130, (d) => C.tempText(o, d.coolant)),
                boostTile(o, 1120, 560, 260),
            );
        }

        // full screen: the night sky and clouds, the pipes round the huge speed, the ground below
        return [night('bg', 0, 0, 1920, 720),
            // C.flat('bgGroundL', 0, 600, 560, 52, ground), C.flat('bgGroundR', 1360, 600, 560, 52, ground),   (GROUND)
            ...(GROUND ? [C.flat('bgGroundL', 0, 600, 560, 52, ground), C.flat('bgGroundR', 1360, 600, 560, 52, ground)] : [])].concat(
            cloud(1, 380, 92, 240),
            cloud(2, 1450, 100, 250),
            // pipe('L', 576, 430, 96, 222), pipe('R', 1248, 430, 96, 222),   (PIPES)
            PIPES ? pipe('L', 576, 430, 96, 222) : [],
            PIPES ? pipe('R', 1248, 430, 96, 222) : [],
            [
                shiftLights(o, 560, 196, 800, 36, 12),
                rpmBar(o, 520, 240, 880, 30),
                star(o, 1430, 196, 56),
                C.text('marioTitle', 40, 205, 300, 36, 'MARIO', titleGold, { align: 0, tracking: 0.25 }),
                C.text('speedDigits', 680, 430, 560, 190, (d) => C.speedText(o, d), speedC),
                C.text('speedUnit', 680, 622, 560, 26, C.speedUnit(o), lbl, { tracking: 0.1 }),
                C.text('clock', 40, 612, 130, 28, C.clock, white, { align: 0 }),
                C.text('outside', 180, 612, 150, 28, (d) => C.outsideText(o, d.outside), groundTxt, { align: 0 }),
                C.text('mode', 1560, 612, 330, 28, C.modeText, groundTxt, { align: 1, tracking: 0.2 }),
            ],
            gearBlock(o),
            fuelBlock(o, 40, 280, 280),
            tempTile('oil', 'OIL', 40, 430, 200, (d) => C.tempText(o, d.oil)),
            tempTile('coolant', 'COOLANT', 40, 520, 200, (d) => C.tempText(o, d.coolant)),
            boostTile(o, 1670, 480, 220),
        );
    },
};
