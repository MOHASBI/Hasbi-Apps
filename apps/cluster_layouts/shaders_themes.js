'use strict';
/**
 * shaders_themes.js - the GLSL ES 1.00 shaders of the newer themes (Neon Drive, Matchday, Hyper Mode), beside
 * the shared ones (shaders.js). A piece uses one with `fs` (engine.js): a text piece keeps its kind, so the
 * engine still feeds it its glyphs, and draws them with one of the text effects here.
 *
 * Same rules as shaders.js: v_uv 0..1 from the layer's top-left, pixels from u_size, the renderer's clock in
 * u_time (pieces with time: true), and one small shader per piece. The backgrounds have no loops but small
 * fixed ones; each is cheaper than Mario Night's sky, which the KOMBI runs.
 */
const { HIGHP, COMMON, GLYPH } = require('./shaders');

const HASH = `
float hash1(float n) { return fract(sin(n) * 43758.5453123); }
`;

/* The text shader's glyph search (shaders.js TEXT_FS) as a function: the field at x (glyph heights from the
 * layer's left) and y (0..1 from the top), from the two glyphs whose centres are nearest. */
const FIELD = `
uniform vec4 u_text[8];
uniform vec4 u_x[8];
float code = -1.0, cx = 0.0, code2 = -1.0, cx2 = 0.0;
/* the two glyphs nearest x, kept in code, cx, code2, cx2 (one search a pixel: its shadow reads the same two) */
void nearest(float x) {
    float best = 1e4, best2 = 1e4;
    code = -1.0; cx = 0.0; code2 = -1.0; cx2 = 0.0;
    for (int i = 0; i < 8; i++) {
        vec4 c = u_x[i], k = u_text[i];
        for (int j = 0; j < 4; j++) {
            float cj = j == 0 ? c.x : j == 1 ? c.y : j == 2 ? c.z : c.w;
            float kj = j == 0 ? k.x : j == 1 ? k.y : j == 2 ? k.z : k.w;
            float dj = abs(x - cj);
            if (dj < best) { best2 = best; code2 = code; cx2 = cx; best = dj; code = kj; cx = cj; }
            else if (dj < best2) { best2 = dj; code2 = kj; cx2 = cj; }
        }
    }
}
/* the field at x, y from the two glyphs found last */
float pair(float x, float y) { return max(sdf(code, vec2(x - cx, y)), sdf(code2, vec2(x - cx2, y))); }
float field(float x, float y) { nearest(x); return pair(x, y); }
`;

/**
 * Text with effects: a fill from u_color (top) to u_color2 (bottom), or chrome (u_chrome 1: bright to white
 * down to the middle, then a hard horizon to a dark band that brightens again); an outline; a drop shadow; a
 * glow; and a shine that sweeps across now and then.
 *   u_fx      outline width (field units, 0..0.35), shadow dx, dy (glyph heights), shine period s (0: none)
 *   u_color (fill top, its alpha the whole text's), u_color2, u_line (outline, a), u_shadow (a), u_glow (a)
 */
const FXTEXT_FS = `#version 100
${HIGHP}${COMMON}${GLYPH}${FIELD}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec4 u_fx;
uniform float u_chrome;
uniform vec4 u_color;
uniform vec3 u_color2;
uniform vec4 u_line;
uniform vec4 u_shadow;
uniform vec4 u_glow;
varying vec2 v_uv;
void main() {
    float h = u_size.y, x = v_uv.x * u_size.x / h, y = v_uv.y;
    float aa = 2.0 / h, w = u_fx.x;
    float s = field(x, y);
    float ink = smoothstep(0.5 - aa, 0.5 + aa, s);
    float line = smoothstep(0.5 - w - aa, 0.5 - w + aa, s) * u_line.a;
    float sh = 0.0;
    if (u_shadow.a > 0.0) sh = smoothstep(0.5 - w - aa, 0.5 - w + aa, pair(x - u_fx.y, y - u_fx.z)) * u_shadow.a;
    float halo = smoothstep(0.08, 0.5 - w, s) * u_glow.a;
    /* the fill: across the capitals' height (about 0.14 to 0.8 of the line) */
    float gy = clamp((y - 0.14) / 0.66, 0.0, 1.0);
    vec3 fill = mix(u_color.rgb, u_color2, gy);
    if (u_chrome > 0.5) {
        fill = gy < 0.5 ? mix(u_color.rgb, vec3(1.0), pow(gy / 0.5, 1.6))
                        : mix(u_color2 * 0.3, u_color2, smoothstep(0.5, 1.0, gy));
        fill = mix(fill, vec3(1.0), (1.0 - smoothstep(0.0, 0.03, abs(gy - 0.5))) * 0.8);
    }
    if (u_fx.w > 0.0) {
        float bw = u_size.x / h;
        float c = fract(u_time / u_fx.w) * (bw + 3.0) - 1.5;
        float sx = (x + y * 0.6 - c) * 5.0;
        fill = mix(fill, vec3(1.0), exp(-sx * sx) * 0.75);
    }
    vec4 acc = vec4(u_glow.rgb, halo * 0.8);
    acc = over(acc, u_shadow.rgb, sh);
    acc = over(acc, u_line.rgb, line);
    acc = over(acc, fill, ink);
    gl_FragColor = vec4(acc.rgb, acc.a * u_color.a);
}`;

/**
 * Text as a stadium's LED board: the layer a board of round lamps, u_dot.x px apart; the lamps under the
 * glyphs lit (u_color), the others dim (u_off), a faint shimmer across the lit ones. Opaque.
 *   u_dot     lamp pitch px, lamp size (0..0.5 of the pitch), shimmer 0..1
 *   u_color (lit, a), u_off (unlit), u_board (between the lamps)
 */
const DOTTEXT_FS = `#version 100
${HIGHP}${COMMON}${GLYPH}${FIELD}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec3 u_dot;
uniform vec4 u_color;
uniform vec3 u_off;
uniform vec3 u_board;
varying vec2 v_uv;
void main() {
    float h = u_size.y;
    vec2 px = v_uv * u_size;
    vec2 c = (floor(px / u_dot.x) + 0.5) * u_dot.x;
    float lit = smoothstep(0.42, 0.55, field(c.x / h, c.y / h));
    float r = u_dot.x * u_dot.y;
    float lamp = clamp(r - length(px - c) + 0.5, 0.0, 1.0);
    float sh = 1.0 - u_dot.z * 0.25 * (0.5 + 0.5 * sin(c.x * 0.02 - u_time * 3.0 + c.y * 0.01));
    vec3 on = u_color.rgb * sh + (1.0 - smoothstep(0.0, r, length(px - c))) * 0.35;
    vec3 col = mix(u_board, mix(u_off, on, lit * u_color.a), lamp);
    col += u_color.rgb * lit * u_color.a * 0.12;
    gl_FragColor = vec4(col, 1.0);
}`;

/**
 * Neon Drive's world: an eighties sunset. A sky from u_top through u_mid to u_hor with a few stars; a big
 * sun striped by gaps that drift down; mountains with a neon rim; below the horizon a neon grid that runs
 * towards you, faster with the car's speed (u_rate: rows a second). Panel coordinates (u_origin).
 *   u_top, u_mid, u_hor, u_sun1 (the sun's top), u_sun2 (its foot and the glow), u_mount, u_rim, u_floor, u_grid
 */
const SYNTH_FS = `#version 100
${HIGHP}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec2 u_origin;
uniform float u_rate;
uniform vec3 u_top;
uniform vec3 u_mid;
uniform vec3 u_hor;
uniform vec3 u_sun1;
uniform vec3 u_sun2;
uniform vec3 u_mount;
uniform vec3 u_rim;
uniform vec3 u_floor;
uniform vec3 u_grid;
varying vec2 v_uv;
const float HOR = 468.0;
void main() {
    vec2 p = v_uv * u_size + u_origin;
    vec3 col;
    if (p.y < HOR) {
        float f = p.y / HOR;
        col = f < 0.6 ? mix(u_top, u_mid, f / 0.6) : mix(u_mid, u_hor, (f - 0.6) / 0.4);
        /* stars, high up */
        vec2 cs = vec2(44.0);
        vec2 c = floor(p / cs);
        float n = c.x * 57.0 + c.y * 131.0;
        if (hash1(n) < 0.3 * (1.0 - f)) {
            vec2 sp = vec2(6.0) + vec2(hash1(n + 1.0), hash1(n + 2.0)) * (cs - 12.0);
            float tw = 0.5 + 0.5 * sin(u_time * (1.0 + 2.0 * hash1(n + 3.0)) + n);
            col += vec3(0.9, 0.9, 1.0) * clamp(1.4 - length(p - c * cs - sp), 0.0, 1.0) * (0.25 + 0.75 * tw) * (1.0 - f);
        }
        /* the sun, its glow and its stripes */
        vec2 sc = vec2(960.0, HOR - 30.0);
        float R = 200.0, ds = length(p - sc);
        col += u_sun2 * exp(-max(ds - R, 0.0) / 70.0) * 0.55;
        float yy = p.y - (sc.y - R * 0.75);
        float gap = 0.0;
        if (yy > 0.0) {
            float ph = mod(yy - u_time * 9.0, 26.0);
            gap = clamp(1.0 + 13.0 * yy / (R * 0.75) - ph + 0.5, 0.0, 1.0);
        }
        vec3 sunc = mix(u_sun1, u_sun2, clamp((p.y - (sc.y - R)) / (1.4 * R), 0.0, 1.0));
        col = mix(col, sunc, clamp(R - ds + 0.5, 0.0, 1.0) * (1.0 - gap));
        /* the mountains: low by the sun, higher to the sides */
        float x = p.x, side = smoothstep(120.0, 760.0, abs(x - 960.0));
        float ridge = HOR - (18.0 + side * (70.0 + 38.0 * sin(x * 0.0047 + 1.0) + 22.0 * sin(x * 0.013 + 2.0) + 9.0 * sin(x * 0.041)));
        if (p.y > ridge) {
            col = mix(u_mount, u_mount * 0.4, clamp((p.y - ridge) / 60.0, 0.0, 1.0));
            /* the wireframe on its slopes */
            float ll = abs(fract((p.y - ridge) / 14.0 + 0.5) - 0.5) * 14.0;
            col += u_rim * clamp(1.2 - ll, 0.0, 1.0) * 0.18 * (1.0 - clamp((p.y - ridge) / 70.0, 0.0, 1.0));
            col = mix(col, u_rim, clamp(2.0 - (p.y - ridge), 0.0, 1.0));
        }
    } else {
        float dy = p.y - HOR + 1.0;
        float z = 900.0 / dy + u_time * u_rate;
        float wz = 900.0 / (dy * dy);
        float dz = min(fract(z), 1.0 - fract(z));
        float hl = clamp(1.0 - dz / max(wz * 1.3, 1e-4), 0.0, 1.0);
        float xw = (p.x - 960.0) * 2.4 / dy, wx = 2.4 / dy;
        float dx = min(fract(xw), 1.0 - fract(xw));
        float vl = clamp(1.0 - dx / max(wx * 1.3, 1e-4), 0.0, 1.0);
        float fade = smoothstep(4.0, 70.0, dy);
        col = mix(u_floor, u_hor * 0.35, exp(-dy / 36.0));
        float g = max(hl, vl) * fade;
        col = mix(col, u_grid, g);
        col += u_grid * exp(-min(dz / wz, dx / wx) / 4.0) * 0.22 * fade;
        col += u_sun2 * exp(-dy / 14.0) * 0.7;
    }
    gl_FragColor = vec4(col, 1.0);
}`;

/**
 * A palm tree's silhouette (Neon Drive): a curved trunk with rings and seven drooping fronds, swaying a little.
 * u_flip 1 mirrors it. See-through outside it.
 *   u_ink (the silhouette), u_rim (a thin neon edge)
 */
const PALM_FS = `#version 100
${HIGHP}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_flip;
uniform vec3 u_ink;
uniform vec3 u_rim;
varying vec2 v_uv;
void main() {
    float W = u_size.x, H = u_size.y;
    vec2 p = v_uv * u_size;
    if (u_flip > 0.5) p.x = W - p.x;
    float sway = sin(u_time * 0.8) * 0.015;
    /* the trunk: from the foot (0.62W, H) leaning left to the crown, thinner as it rises */
    float t = clamp(1.0 - p.y / H, 0.0, 1.0);
    vec2 crown = vec2(W * (0.42 + sway * 4.0), H * 0.3);
    float k = clamp((H - p.y) / (H - crown.y), 0.0, 1.0);
    float tx = mix(W * 0.62, crown.x, k) + sin(k * 3.14159) * W * 0.06;
    float tw = mix(W * 0.05, W * 0.022, k);
    float d = abs(p.x - tx) - tw;
    d = p.y < crown.y ? 1e3 : d;
    float ring = step(0.5, fract(k * 22.0)) * step(d, 0.0);
    /* the fronds: arcs drooping from the crown */
    float a = 1e3;
    for (int i = 0; i < 7; i++) {
        float fi = float(i);
        float ang = -2.9 + fi * 0.97 + sin(u_time * 0.9 + fi) * 0.03;
        float L = W * (0.34 + 0.08 * hash1(fi + 3.0));
        vec2 dir = vec2(cos(ang), sin(ang));
        vec2 q = p - crown;
        float along = dot(q, dir);
        float u = clamp(along / L, 0.0, 1.0);
        vec2 mid = crown + dir * along + vec2(0.0, u * u * L * 0.55);
        float wdt = L * 0.2 * sin(3.14159 * min(1.0, u * 1.1)) * (0.8 + 0.2 * abs(sin(u * 34.0)));
        float fd = (along < 0.0 || along > L) ? 1e3 : length(p - mid) - wdt;
        a = min(a, fd);
    }
    d = min(d, a);
    vec3 col = u_ink * (1.0 - ring * 0.25);
    col = mix(col, u_rim, clamp(1.5 - abs(d + 1.5), 0.0, 1.0) * 0.8);
    gl_FragColor = vec4(col, clamp(0.5 - d, 0.0, 1.0));
}`;

/**
 * Matchday's stadium at night: the sky, two floodlight towers with their glare and beams, the stands full of
 * a crowd in the teams' colours (camera flashes, and a wave that runs round now and then: more of both with
 * u_hype), the advertising boards running colours, and the pitch in perspective with its mowing stripes,
 * touchline, halfway line and centre circle. Panel coordinates (u_origin).
 *   u_hype    0..1 (the revs): flashes, the wave's speed
 *   u_sky0, u_sky1, u_stand, u_team1, u_team2, u_grass1, u_grass2, u_lines, u_light
 */
const PITCH_FS = `#version 100
${HIGHP}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec2 u_origin;
uniform float u_hype;
uniform vec3 u_sky0;
uniform vec3 u_sky1;
uniform vec3 u_stand;
uniform vec3 u_team1;
uniform vec3 u_team2;
uniform vec3 u_grass1;
uniform vec3 u_grass2;
uniform vec3 u_lines;
uniform vec3 u_light;
varying vec2 v_uv;
const float STAND = 150.0, BOARD = 404.0, PITCH = 430.0;
float lamp(vec2 p, vec2 c) {
    /* a floodlight's bank of lamps, 5 x 3, and its glare */
    vec2 q = p - c;
    float bank = step(abs(q.x), 64.0) * step(abs(q.y), 24.0);
    vec2 g = fract((q + vec2(64.0, 24.0)) / vec2(25.6, 16.0)) - 0.5;
    float bulbs = bank * clamp(1.0 - length(g * vec2(25.6, 16.0)) / 6.0, 0.0, 1.0);
    return bulbs + exp(-length(q) / 90.0) * 0.55 + exp(-length(q) / 400.0) * 0.18;
}
void main() {
    vec2 p = v_uv * u_size + u_origin;
    float t = u_time;
    vec3 col;
    if (p.y < STAND) {
        col = mix(u_sky0, u_sky1, p.y / STAND);
    } else if (p.y < BOARD) {
        /* the stands: tiers of seats, a crowd in cells */
        float yy = p.y - STAND;
        float tier = floor(yy / 15.0);
        col = u_stand * (0.75 + 0.25 * mod(tier, 2.0));
        float wavex = mod(t * (260.0 + 260.0 * u_hype), 3200.0) - 300.0;
        float wv = (p.x - wavex) / 90.0;
        float up = exp(-wv * wv);
        vec2 cs = vec2(11.0, 15.0);
        vec2 c = floor(vec2(p.x, yy) / cs);
        float n = c.x * 37.0 + c.y * 173.0;
        vec2 f = vec2(p.x, yy) - c * cs;
        float pick = hash1(n);
        vec3 who = mix(pick < 0.45 ? u_team1 : pick < 0.8 ? u_team2 : vec3(0.55, 0.5, 0.45), u_stand, 0.35);
        float lift = up * 5.0;
        float head = clamp(3.4 - length(f - vec2(5.5, 5.0 - lift)), 0.0, 1.0);
        float body = step(abs(f.x - 5.5), 4.0) * step(9.0 - lift, f.y);
        float lit = 0.2 + 0.18 * (1.0 - yy / (BOARD - STAND)) + up * 0.3;
        col = mix(col, who * lit, max(head, body * 0.85));
        /* camera flashes */
        float fl = hash1(n * 0.37 + floor(t * 8.0 + pick * 3.0) * 1.31);
        if (fl > 0.9975 - 0.004 * u_hype) col += vec3(1.0) * clamp(4.0 - length(f - vec2(5.5, 6.0)), 0.0, 1.0) * 1.4;
    } else if (p.y < PITCH) {
        /* the advertising boards: blocks of the teams' colours running along */
        float k = floor((p.x + t * 140.0) / 240.0);
        float sel = mod(k, 3.0);
        col = sel < 0.5 ? u_team1 : sel < 1.5 ? u_team2 : vec3(0.95);
        float bar = step(0.5, fract((p.x + t * 140.0) / 24.0)) * 0.15;
        col = col * (0.75 + bar) * (0.85 + 0.15 * step(PITCH - 6.0, p.y));
    } else {
        /* the pitch, a camera high in the stand: perspective from a horizon above the boards */
        float dy = p.y - PITCH + 70.0;
        float X = (p.x - 960.0) / dy * 1.6;
        float stripe = mod(floor(X * 1.25 + 100.0), 2.0);
        col = mix(u_grass1, u_grass2, stripe);
        float cxw = (p.x - 960.0) / 700.0;
        col *= 0.8 + 0.25 * exp(-cxw * cxw);
        float px = dy / 1.6;                                    /* screen px per unit of X */
        float lw = 1.3;
        float l = clamp(lw - abs(p.y - (PITCH + 8.0)), 0.0, 1.0);                       /* the touchline */
        l = max(l, clamp(lw - abs(X) * px, 0.0, 1.0));                                 /* the halfway line */
        /* the centre circle, radius 2 on the ground (X and the depth Zd in the same units), its centre at depth 8;
         * its distance turned into screen px by the gradient of the projection */
        float Zd = 1600.0 / dy;
        vec2 w = vec2(X, Zd - 8.0);
        float lw2 = length(w);
        vec2 nrm = w / max(lw2, 1e-4);
        vec2 grad = vec2(nrm.x * 1.6 / dy, -nrm.x * X / dy - nrm.y * 1600.0 / (dy * dy));
        float dpx = (lw2 - 2.0) / max(length(grad), 1e-5);
        l = max(l, clamp(lw * 1.2 - abs(dpx), 0.0, 1.0));
        l = max(l, clamp(4.0 - lw2 / max(length(grad), 1e-5) * 0.5, 0.0, 1.0));       /* the spot */
        col = mix(col, u_lines, l * 0.85);
    }
    /* the floodlights over everything above the pitch, and their light on the grass */
    vec2 L1 = vec2(150.0, 70.0), L2 = vec2(1770.0, 70.0);
    float lt = lamp(p, L1) + lamp(p, L2);
    col += u_light * lt * (p.y < STAND + 10.0 ? 1.0 : 0.45);
    if (p.y >= PITCH) col += u_light * 0.08 * (exp(-length(p - vec2(450.0, 560.0)) / 380.0) + exp(-length(p - vec2(1470.0, 560.0)) / 380.0));
    gl_FragColor = vec4(col, 1.0);
}`;

/**
 * A football (Matchday): a lit ball of black patches and white panels turning (u_spin: turns a second), a
 * shadow on the grass under it, and with u_bounce 1 bouncing (keepy-uppy). See-through outside it.
 *   u_white, u_black, u_shadowc
 */
const BALL_FS = `#version 100
${HIGHP}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_spin;
uniform float u_bounce;
uniform vec3 u_white;
uniform vec3 u_black;
uniform vec3 u_shadowc;
varying vec2 v_uv;
void main() {
    vec2 p = v_uv * u_size;
    float R = u_size.x * 0.42;
    float hop = u_bounce * abs(sin(u_time * 3.2)) * (u_size.y - 2.0 * R - 16.0);
    vec2 c = vec2(u_size.x * 0.5, u_size.y - R - 12.0 - hop);
    /* the shadow, smaller and fainter as it rises */
    float sk = 1.0 - 0.5 * hop / max(1.0, u_size.y);
    vec2 sq = (p - vec2(u_size.x * 0.5, u_size.y - 9.0)) / vec2(R * 0.95 * sk, 6.0);
    vec4 acc = vec4(u_shadowc, clamp(1.0 - length(sq), 0.0, 1.0) * 0.55 * sk);
    vec2 q = (p - c) / R;
    float r2 = dot(q, q);
    if (r2 < 1.0) {
        vec3 n = vec3(q.x, -q.y, sqrt(1.0 - r2));
        float a = u_time * u_spin * 6.2832;
        /* turn about a tilted axis: round y, then a fixed tilt round x */
        vec3 m = vec3(n.x * cos(a) + n.z * sin(a), n.y, -n.x * sin(a) + n.z * cos(a));
        m = vec3(m.x, m.y * 0.8 - m.z * 0.6, m.y * 0.6 + m.z * 0.8);
        /* the 12 pentagons at an icosahedron's vertices (6 axes, both ends) */
        float g = 1.618034;
        float d1 = abs(dot(m, normalize(vec3(0.0, 1.0, g))));
        d1 = max(d1, abs(dot(m, normalize(vec3(0.0, -1.0, g)))));
        d1 = max(d1, abs(dot(m, normalize(vec3(1.0, g, 0.0)))));
        d1 = max(d1, abs(dot(m, normalize(vec3(-1.0, g, 0.0)))));
        d1 = max(d1, abs(dot(m, normalize(vec3(g, 0.0, 1.0)))));
        d1 = max(d1, abs(dot(m, normalize(vec3(-g, 0.0, 1.0)))));
        float spot = smoothstep(0.925, 0.935, d1);
        float seam = 1.0 - (1.0 - smoothstep(0.0, 0.012, abs(d1 - 0.86))) * 0.55;
        vec3 base = mix(u_white * seam, u_black, spot);
        vec3 L = normalize(vec3(-0.5, 0.6, 0.65));
        float dif = 0.35 + 0.75 * max(dot(n, L), 0.0);
        float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 24.0) * 0.6;
        vec3 col = base * dif + spec;
        col = mix(col, col * 0.55, smoothstep(0.75, 1.0, r2));
        acc = vec4(col, clamp((1.0 - sqrt(r2)) * R + 0.5, 0.0, 1.0));
        acc.a = max(acc.a, 0.0);
    }
    gl_FragColor = acc;
}`;

/**
 * A football shirt (Matchday), the gear's number goes on it: body, sleeves with trim, a V collar, optional
 * vertical stripes (u_stripes: their count, 0 none), folds that move a little as if in the wind.
 *   u_main, u_alt (the stripes), u_trim
 */
const SHIRT_FS = `#version 100
${HIGHP}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_stripes;
uniform vec3 u_main;
uniform vec3 u_alt;
uniform vec3 u_trim;
varying vec2 v_uv;
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
void main() {
    float W = u_size.x, H = u_size.y;
    vec2 p = v_uv * u_size - vec2(W * 0.5, 0.0);
    /* the body, wider at the shoulders */
    float sh = mix(1.0, 0.86, clamp(p.y / H, 0.0, 1.0));
    float body = box(vec2(p.x / sh, p.y - H * 0.55), vec2(W * 0.3, H * 0.44), 10.0);
    /* the sleeves: boxes turned down at the shoulders */
    vec2 s = vec2(abs(p.x) - W * 0.36, p.y - H * 0.27);
    float ca = cos(0.55), sa = sin(0.55);
    s = vec2(ca * s.x + sa * s.y, -sa * s.x + ca * s.y);
    float sleeve = box(s, vec2(W * 0.15, H * 0.1), 8.0);
    float d = min(body, sleeve);
    /* the collar: a V cut out at the top */
    float v = (p.y - H * 0.11) - (H * 0.1 - abs(p.x) * 0.9);
    float neck = max(v, abs(p.x) - W * 0.11);
    d = max(d, -neck);
    vec3 col = u_main;
    if (u_stripes > 0.5) col = mod(floor((p.x / (W * 0.6) + 0.5) * u_stripes * 2.0), 2.0) < 0.5 ? u_main : u_alt;
    col = mix(col, u_trim, step(sleeve, 0.0) * step(W * 0.15 - 16.0, s.x) * step(0.0, body));
    col = mix(col, u_trim, clamp(1.0 - abs(v) / 6.0, 0.0, 1.0) * step(abs(p.x), W * 0.12));
    float fold = sin(p.x * 0.05 + u_time * 1.6 + p.y * 0.018) * 0.5 + 0.5;
    col *= 0.86 + 0.18 * fold;
    col *= 0.8 + 0.25 * (1.0 - p.y / H);
    col = mix(col, col * 0.4, clamp(1.0 - abs(d + 1.5) / 2.0, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(0.5 - d, 0.0, 1.0));
}`;

/**
 * Hyper Mode's page (a shonen manga's): paper with screentone dots that grow towards the edges, the focus
 * lines rushing in towards the middle (more, closer and redrawn faster with u_power), an aura of colour
 * behind the middle when powered up, and the page cut into panels by slanted frames with white gutters.
 *   u_power   0..1 (speed and revs together), u_aura 0..1 (the sport colours)
 *   u_paper, u_tone (the dots), u_ink (lines and frames), u_aurac
 */
const MANGA_FS = `#version 100
${HIGHP}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec2 u_origin;
uniform float u_power;
uniform float u_aura;
uniform vec3 u_paper;
uniform vec3 u_tone;
uniform vec3 u_ink;
uniform vec3 u_aurac;
varying vec2 v_uv;
void main() {
    vec2 p = v_uv * u_size + u_origin;
    float t = u_time;
    /* the panels: a slanted frame left and right of the middle */
    float eL = 520.0 - p.y * 0.18, eR = 1400.0 + p.y * 0.14;
    float side = p.x < eL ? -1.0 : p.x > eR ? 1.0 : 0.0;
    float edge = min(abs(p.x - eL), abs(p.x - eR));
    vec2 c = vec2(960.0, 360.0);
    vec2 d = p - c;
    vec2 de = d / vec2(1.9, 1.0);
    float r = length(de);
    vec3 col = u_paper;
    /* the screentone, turned 45 degrees: dots that grow away from the middle (in the side panels, from top to bottom) */
    vec2 tp = vec2(p.x + p.y, p.x - p.y) * 0.7071 / 9.0;
    vec2 tf = fract(tp) - 0.5;
    float grow = side == 0.0 ? smoothstep(160.0, 520.0, r) : 0.25 + 0.5 * (p.y / 720.0);
    float tdot = clamp((0.42 * grow - length(tf)) * 9.0 + 0.5, 0.0, 1.0);
    col = mix(col, u_tone, tdot * 0.85);
    if (side == 0.0) {
        /* the aura */
        float ang = atan(d.y, d.x);
        float fl = 0.6 + 0.4 * sin(ang * 9.0 + t * 7.0) * sin(ang * 5.0 - t * 4.0);
        col = mix(col, u_aurac, u_aura * exp(-max(r - 140.0, 0.0) / 160.0) * fl * 0.55);
        /* the focus lines: 180 slots round the middle, redrawn 8 to 20 times a second */
        float N = 180.0;
        float k = floor((ang / 6.2832 + 0.5) * N);
        float frame = floor(t * (8.0 + 12.0 * u_power));
        float sd = k * 13.17 + frame * 7.31;
        if (hash1(sd) < 0.25 + 0.6 * u_power) {
            float a0 = (k + 0.2 + 0.6 * hash1(sd + 1.0)) / N * 6.2832 - 3.14159;
            float r0 = 230.0 + 170.0 * hash1(sd + 2.0) - 90.0 * u_power;
            float da = abs(ang - a0) * length(d);
            float wdt = (r - r0) * (0.012 + 0.02 * hash1(sd + 3.0));
            float line = step(r0, r) * clamp(wdt - da + 0.5, 0.0, 1.0);
            col = mix(col, u_ink, line);
        }
    }
    /* the frames: a thick ink line with a white gutter outside */
    col = mix(col, vec3(1.0), clamp(9.0 - edge, 0.0, 1.0));
    col = mix(col, u_ink, clamp(4.5 - abs(edge - 9.0), 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
}`;

/**
 * A comic burst (Hyper Mode): a jagged starburst, its spikes shaking as if drawn fresh each frame (faster
 * with u_shake), with an ink outline and an offset shadow in u_shadowc. See-through outside it.
 *   u_shake 0..1, u_fill, u_line, u_shadowc
 */
const BURST_FS = `#version 100
${HIGHP}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_shake;
uniform vec3 u_fill;
uniform vec3 u_line;
uniform vec3 u_shadowc;
varying vec2 v_uv;
float burst(vec2 q, float R, float frame) {
    float ang = atan(q.y, q.x) / 6.2832 + 0.5;
    float N = 15.0;
    float i = floor(ang * N), f = fract(ang * N);
    float tipA = 0.82 + 0.18 * hash1(i + frame * 3.7), tipB = 0.82 + 0.18 * hash1(mod(i + 1.0, N) + frame * 3.7);
    float tip = mix(tipA, tipB, step(0.5, f));
    float rr = R * mix(0.66, tip, 1.0 - abs(2.0 * f - 1.0));
    return (length(q) - rr) * 0.8;
}
void main() {
    vec2 p = v_uv * u_size;
    vec2 c = u_size * 0.5;
    float R = min(u_size.x, u_size.y) * 0.47;
    float frame = floor(u_time * (3.0 + 9.0 * u_shake));
    float pulse = 1.0 + 0.03 * sin(u_time * (4.0 + 8.0 * u_shake));
    float ds = burst((p - c - vec2(10.0, 12.0)) / vec2(1.25, 1.0), R * 0.94 * pulse, frame);
    float d = burst((p - c) / vec2(1.25, 1.0), R * 0.94 * pulse, frame);
    vec4 acc = vec4(u_shadowc, clamp(0.5 - ds, 0.0, 1.0));
    vec3 col = mix(u_fill, u_line, clamp(5.0 + d + 0.5, 0.0, 1.0));
    float a = clamp(0.5 - d, 0.0, 1.0);
    vec3 o = col * a + acc.rgb * acc.a * (1.0 - a);
    float oa = a + acc.a * (1.0 - a);
    gl_FragColor = vec4(oa > 0.0 ? o / oa : col, oa);
}`;

/**
 * Sunset Heat's world: a beach city at sunset. A sky from u_top through u_mid to u_hor with soft streaks of
 * cloud drifting; the sun sinking into the sea; art-deco towers at the sides with windows lighting up and going
 * out; the sea below, its swell shimmering and the sun's path broken into dashes. With u_siren (sport) police
 * lights flash red and blue in from the sides. Panel coordinates (u_origin).
 *   u_top, u_mid, u_hor, u_sun, u_city, u_window, u_sea1 (by the horizon), u_sea2 (near)
 */
const COAST_FS = `#version 100
${HIGHP}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec2 u_origin;
uniform float u_siren;
uniform vec3 u_top;
uniform vec3 u_mid;
uniform vec3 u_hor;
uniform vec3 u_sun;
uniform vec3 u_city;
uniform vec3 u_window;
uniform vec3 u_sea1;
uniform vec3 u_sea2;
varying vec2 v_uv;
const float HOR = 432.0;
void main() {
    vec2 p = v_uv * u_size + u_origin;
    float t = u_time;
    vec3 col;
    vec2 sc = vec2(960.0, HOR + 20.0);
    float R = 150.0;
    if (p.y < HOR) {
        float f = p.y / HOR;
        col = f < 0.55 ? mix(u_top, u_mid, f / 0.55) : mix(u_mid, u_hor, (f - 0.55) / 0.45);
        /* streaks of cloud */
        float band = sin(p.y * 0.045 + sin(p.x * 0.004 + t * 0.05) * 2.0) * sin(p.x * 0.0021 - t * 0.03 + p.y * 0.01);
        col = mix(col, mix(u_mid, u_hor, 0.5) * 1.15, smoothstep(0.55, 0.95, band) * 0.35 * smoothstep(0.15, 0.6, f));
        /* the sun and its glow */
        float ds = length(p - sc);
        col += u_sun * exp(-max(ds - R, 0.0) / 90.0) * 0.5;
        col = mix(col, mix(u_sun, vec3(1.0, 0.97, 0.85), 0.4 - 0.4 * (p.y - (sc.y - R)) / R), clamp(R - ds + 0.5, 0.0, 1.0));
        /* the towers, at the sides */
        float side = p.x < 960.0 ? p.x : 1920.0 - p.x;
        if (side < 640.0) {
            float cw = 52.0;
            float ci = floor(p.x / cw), fx = p.x - ci * cw;
            float hh = hash1(ci * 3.7);
            float tall = (60.0 + 190.0 * hh) * (0.45 + 0.55 * (1.0 - side / 640.0));
            float gapL = 4.0 + 6.0 * hash1(ci + 9.0);
            float top = HOR - tall;
            /* a stepped top: narrower above */
            float stepw = cw * 0.22;
            float inStep = step(stepw, fx) * step(fx, cw - stepw);
            float inBody = step(gapL, fx) * step(fx, cw - 3.0);
            float spire = step(abs(fx - cw * 0.5), 2.0) * step(top - 28.0 * step(0.7, hh), p.y);
            float b = max(max(inBody * step(top + 14.0, p.y), inStep * inBody * step(top, p.y)), spire);
            if (b > 0.5) {
                col = u_city;
                vec2 w = vec2(fx, p.y - top);
                vec2 wc = floor(w / vec2(8.0, 11.0));
                vec2 wf = w - wc * vec2(8.0, 11.0);
                float on = step(0.62, hash1(ci * 31.0 + wc.x * 7.0 + wc.y * 13.0 + floor(t * 0.15 + hash1(wc.y + ci)) * 1.7));
                float win = step(2.0, wf.x) * step(wf.x, 5.0) * step(3.0, wf.y) * step(wf.y, 8.0) * step(top + 18.0, p.y) * inBody;
                col = mix(col, u_window, on * win * 0.9);
            }
        }
    } else {
        float dy = p.y - HOR;
        float g = clamp(dy / 214.0, 0.0, 1.0);
        col = mix(u_sea1, u_sea2, sqrt(g));
        /* the swell: bright crests in lines that get further apart towards you */
        float z = 40.0 / (dy + 3.0);
        float crest = sin(z * 40.0 + t * 1.3 + sin(p.x * 0.01 + z * 8.0) * 1.5);
        col += u_hor * smoothstep(0.85, 1.0, crest) * 0.12 * (1.0 - g * 0.5);
        /* the sun's path */
        float wdt = 30.0 + dy * 1.1;
        float dx = (p.x - 960.0) / wdt;
        float dash = step(0.45, fract(z * 6.0 + sin(p.x * 0.05 + t * 2.0) * 0.25 - t * 0.4));
        col = mix(col, u_sun * 1.2, exp(-dx * dx * 2.0) * dash * (0.85 - g * 0.5));
        col += u_hor * exp(-dy / 10.0) * 0.5;
    }
    /* the police lights */
    if (u_siren > 0.0) {
        float ph = step(0.5, fract(t * 1.8));
        float blink = 0.6 + 0.4 * step(0.5, fract(t * 7.2));
        vec3 red = vec3(1.0, 0.1, 0.15), blue = vec3(0.15, 0.35, 1.0);
        col += mix(red, blue, ph) * exp(-p.x / 260.0) * 0.55 * blink * u_siren;
        col += mix(blue, red, ph) * exp(-(1920.0 - p.x) / 260.0) * 0.55 * blink * u_siren;
    }
    gl_FragColor = vec4(col, 1.0);
}`;

/**
 * A heat level (Sunset Heat): five stars in a row, u_level of them lit (all five flashing), the others outlined.
 *   u_on, u_off, u_line
 */
const HEAT_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_level;
uniform vec3 u_on;
uniform vec3 u_off;
uniform vec3 u_line;
varying vec2 v_uv;
float star5(vec2 p, float r, float rf) {
    vec2 k1 = vec2(0.809016994, -0.587785252), k2 = vec2(-k1.x, k1.y);
    p.x = abs(p.x);
    p -= 2.0 * max(dot(k1, p), 0.0) * k1;
    p -= 2.0 * max(dot(k2, p), 0.0) * k2;
    p.x = abs(p.x);
    p.y -= r;
    vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
    float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
    return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
void main() {
    vec2 p = v_uv * u_size;
    float cw = u_size.x / 5.0;
    float i = floor(p.x / cw);
    vec2 q = p - vec2((i + 0.5) * cw, u_size.y * 0.53);
    float r = min(cw, u_size.y) * 0.46;
    float d = star5(q * vec2(1.0, -1.0), r, 0.45);
    float lit = step(i + 0.5, u_level);
    float flash = u_level > 4.5 ? step(0.5, fract(u_time * 2.5)) : 1.0;
    vec3 fill = mix(u_off, u_on, lit * flash);
    vec4 acc = vec4(fill, clamp(0.5 - d, 0.0, 1.0) * mix(0.35, 1.0, lit));
    acc = over(acc, u_line, clamp(1.6 - abs(d + 1.2), 0.0, 1.0));
    gl_FragColor = acc;
}`;

/**
 * A radar minimap (Sunset Heat): a round map of streets that scroll down past you as you drive (u_rate: blocks a
 * second), turning slowly, a sweep going round, a few blips, a ring, a north mark, and you as an arrow in the
 * middle. See-through outside the ring.
 *   u_land, u_road, u_water, u_ring, u_sweep, u_me, u_blip1, u_blip2
 */
const RADAR_FS = `#version 100
${HIGHP}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_rate;
uniform vec3 u_land;
uniform vec3 u_road;
uniform vec3 u_water;
uniform vec3 u_ring;
uniform vec3 u_sweep;
uniform vec3 u_me;
uniform vec3 u_blip1;
uniform vec3 u_blip2;
varying vec2 v_uv;
void main() {
    vec2 p = v_uv * u_size;
    vec2 c = u_size * 0.5;
    float R = min(u_size.x, u_size.y) * 0.5 - 3.0;
    vec2 q = p - c;
    float r = length(q);
    if (r > R + 1.0) { gl_FragColor = vec4(0.0); return; }
    float t = u_time;
    /* the map, turned slowly, scrolling towards you */
    float a = sin(t * 0.07) * 0.6;
    vec2 m = vec2(cos(a) * q.x - sin(a) * q.y, sin(a) * q.x + cos(a) * q.y);
    m.y -= t * u_rate * 46.0;
    vec2 cell = floor(m / 46.0), f = m - cell * 46.0;
    float hb = hash1(cell.x * 17.0 + cell.y * 59.0);
    vec3 col = hb < 0.12 ? u_water : u_land * (0.9 + 0.2 * hash1(cell.x * 3.0 + cell.y * 7.0));
    float road = max(1.0 - smoothstep(2.0, 3.5, abs(f.x - 23.0)), 1.0 - smoothstep(2.0, 3.5, abs(f.y - 23.0)));
    float avenue = 1.0 - smoothstep(3.0, 4.5, abs(m.x));
    col = mix(col, u_road, max(road * 0.7, avenue));
    /* the sweep: a bright edge and a fading trail behind it */
    float ang = atan(q.y, q.x);
    float sw = fract((ang / 6.2832) - t * 0.35);
    col += u_sweep * pow(1.0 - sw, 6.0) * 0.45;
    /* blips that light as the sweep passes */
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float ba = hash1(fi + floor(t * 0.1) * 3.1) * 6.2832, br = R * (0.3 + 0.55 * hash1(fi + 7.0 + floor(t * 0.1)));
        vec2 bp = vec2(cos(ba), sin(ba)) * br;
        float lit = pow(1.0 - fract(ba / 6.2832 - t * 0.35), 3.0);
        float d = length(q - bp);
        col = mix(col, i == 1 ? u_blip2 : u_blip1, clamp(5.0 - d, 0.0, 1.0) * (0.35 + 0.65 * lit));
    }
    /* darker towards the rim, the ring, the north mark */
    col *= 0.75 + 0.25 * (1.0 - r / R);
    col = mix(col, u_ring, clamp(1.0 - abs(r - R + 3.0) / 3.0, 0.0, 1.0));
    vec2 nq = q - vec2(0.0, -R + 3.0);
    col = mix(col, u_ring, clamp(9.0 - length(nq), 0.0, 1.0));
    /* you: an arrow pointing up */
    vec2 me = q / 14.0;
    float arrow = max(abs(me.x) * 1.7 + me.y - 0.9, -me.y - 0.6 + abs(me.x) * 0.6);
    col = mix(col, vec3(0.0), clamp(1.0 - (arrow - 0.15) * 14.0, 0.0, 1.0));
    col = mix(col, u_me, clamp(1.0 - arrow * 14.0, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(R + 0.5 - r, 0.0, 1.0));
}`;

/**
 * A phone (Sunset Heat): a dark body with rounded corners, its screen lit in a gradient, a notch, and a message
 * bubble on it; the texts are pieces of their own on top. u_alpha shows and hides it all.
 *   u_body, u_screen1 (top), u_screen2 (bottom), u_bubble
 */
const PHONE_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform vec3 u_body;
uniform vec3 u_screen1;
uniform vec3 u_screen2;
uniform vec3 u_bubble;
uniform float u_alpha;
varying vec2 v_uv;
float rbox(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
void main() {
    vec2 p = v_uv * u_size, h = u_size * 0.5;
    float body = rbox(p - h, h - 2.0, 26.0);
    float screen = rbox(p - h, h - 12.0, 18.0);
    vec3 col = u_body;
    vec3 scr = mix(u_screen1, u_screen2, v_uv.y);
    col = mix(col, scr, clamp(0.5 - screen, 0.0, 1.0));
    float notch = rbox(p - vec2(h.x, 16.0), vec2(34.0, 8.0), 8.0);
    col = mix(col, u_body, clamp(0.5 - notch, 0.0, 1.0));
    float bubble = rbox(p - vec2(h.x, u_size.y * 0.62), vec2(h.x - 26.0, u_size.y * 0.24), 16.0);
    col = mix(col, u_bubble, clamp(0.5 - bubble, 0.0, 1.0) * 0.95);
    col = mix(col, vec3(1.0), clamp(1.2 - abs(body + 1.0), 0.0, 1.0) * 0.25);
    gl_FragColor = vec4(col, clamp(0.5 - body, 0.0, 1.0) * u_alpha);
}`;

module.exports = { FXTEXT_FS, DOTTEXT_FS, SYNTH_FS, PALM_FS, PITCH_FS, BALL_FS, SHIRT_FS, MANGA_FS, BURST_FS, COAST_FS, HEAT_FS, RADAR_FS, PHONE_FS };
