'use strict';
/**
 * shaders.js - the GLSL ES 1.00 fragment shaders the instrument cluster runs to draw a layout.
 *
 * The cluster render service publishes a RAMSES scene; the KOMBI's own renderer subscribes to it and draws
 * it on the cluster's GPU. So nothing here is drawn on the head unit and no picture is sent: each piece of
 * a layout is an effect layer (one of these shaders over a rectangle), and what changes while driving is a
 * uniform (a needle's value: one number) or a few glyph codes. The only pixels ever sent are the glyph
 * atlas (font.js), once.
 *
 * Coordinates: v_uv runs 0..1 from the layer's top-left (the service's quad vertex shader); the shaders work
 * in the layer's pixels (u_size). Angles are degrees clockwise from 12 o'clock. The glyph atlas holds signed
 * distance fields (0.5 at the outline), so numerals stay sharp at any size and can glow.
 *
 * Kinds (engine.js makes the layers): FLAT a colour; PANEL a rounded card with a gradient and an edge; DIAL a
 * round dial with its needle; BAND a gauge along an arc of a circle (segmented or solid); TEXT a line of
 * glyphs.
 */

const HIGHP = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';

const COMMON = `
const float DEG = 0.017453293;
/* 1 inside a..b, with a pixel's soft edge */
float span(float x, float a, float b) { return clamp(x - a + 0.5, 0.0, 1.0) * clamp(b - x + 0.5, 0.0, 1.0); }
/* straight-alpha "over": c at coverage a over acc */
vec4 over(vec4 acc, vec3 c, float a) {
    float oa = a + acc.a * (1.0 - a);
    if (oa <= 0.0) return vec4(0.0);
    return vec4((c * a + acc.rgb * acc.a * (1.0 - a)) / oa, oa);
}
`;

/* Glyph lookup: code (cell) and a point in its box (g.x glyph heights from its centre line, g.y 0..1 from
 * the top) -> the distance field value, 0 outside the glyph's cell. */
const GLYPH = `
uniform sampler2D u_font;
uniform vec3 u_font_cells;        /* cells a row, a cell's width in glyph heights, rows */
float sdf(float code, vec2 g) {
    float u = 0.5 + g.x / u_font_cells.y;
    if (code < 0.0 || u < 0.0 || u > 1.0 || g.y < 0.0 || g.y > 1.0) return 0.0;
    float row = floor(code / u_font_cells.x + 0.001), col = code - row * u_font_cells.x;
    return texture2D(u_font, vec2((col + u) / u_font_cells.x, (row + g.y) / u_font_cells.z)).r;
}
/* a number's digit i (0 = leftmost) of n digits */
float digitOf(float v, float i, float n) {
    float p = n - 1.0 - i;
    float div = p < 0.5 ? 1.0 : p < 1.5 ? 10.0 : 100.0;
    return mod(floor(v / div + 0.001), 10.0);
}
`;

/** A flat colour over the layer. */
const FLAT_FS = `#version 100
precision mediump float;
uniform vec4 u_color;
void main() { gl_FragColor = u_color; }`;

/**
 * A rounded card of glass: a vertical gradient, a faint diagonal sheen, a light along its top edge, a border
 * brighter at the top than the bottom, and a soft shadow inside its lower edge.
 *   u_box     corner radius, border width, top light (0..1), opacity
 */
const PANEL_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform vec4 u_box;
uniform vec3 u_top;
uniform vec3 u_bottom;
uniform vec3 u_border;
varying vec2 v_uv;
void main() {
    vec2 p = v_uv * u_size, h = u_size * 0.5, q = abs(p - h) - (h - u_box.x);
    float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_box.x;   /* < 0 inside */
    float inside = clamp(0.5 - dist, 0.0, 1.0);
    if (inside <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec3 col = mix(u_top, u_bottom, v_uv.y);
    col += vec3(1.0) * 0.022 * u_box.z * smoothstep(0.55, 0.0, abs(v_uv.x - v_uv.y * 0.6 - 0.15));
    col += u_border * u_box.z * 0.45 * clamp(1.0 - p.y / 22.0, 0.0, 1.0);
    col *= 1.0 - 0.25 * u_box.z * smoothstep(0.75, 1.0, v_uv.y);
    vec3 edge = mix(u_border * 1.7, u_border * 0.6, v_uv.y);
    col = mix(col, edge, clamp(dist + u_box.y + 0.5, 0.0, 1.0) * (u_box.y > 0.0 ? 1.0 : 0.0));
    gl_FragColor = vec4(col, inside * u_box.w);
}`;

/**
 * A round dial with its needle, all in one square quad: the face (shaded, with depth near the rim), a
 * metal bezel, an optional value arc (a lit band from the start to the needle), the red zone, minor and
 * major ticks, numerals at the major ticks (digits from the atlas), a backlight glow round the markings, the
 * needle with its shadow and glow, the hub and a faint glass reflection.
 *   u_scale   max, major step, minor step, red zone start (>= max: none)
 *   u_arc     start and end angle, numeral height px (0: none), numeral radius px
 *   u_needle_dim  length, tail, width at the hub, width at the tip (px)
 *   u_look    backlight glow 0..1, metal 0..1, value arc 0/1, value arc radius (px from the face's edge in)
 *   u_look2   bezel width px, size scale (1 for a 640 px dial: ticks and hub scale with it), needle
 *             shadow 0..1, glass 0..1
 *   u_value   the reading on the scale
 */
const DIAL_FS = `#version 100
${HIGHP}${COMMON}${GLYPH}
uniform vec2 u_size;
uniform vec4 u_scale;
uniform vec4 u_arc;
uniform vec4 u_needle_dim;
uniform vec4 u_look;
uniform vec4 u_look2;
uniform float u_value;
uniform float u_digit_adv;
uniform vec3 u_face0;
uniform vec3 u_face1;
uniform vec3 u_bezel;
uniform vec3 u_bezel2;
uniform vec3 u_tick;
uniform vec3 u_minor;
uniform vec3 u_num;
uniform vec3 u_red;
uniform vec3 u_needle;
uniform vec3 u_hub;
uniform vec3 u_accent;
uniform vec3 u_glow;
varying vec2 v_uv;

float angleOf(float v) { return mix(u_arc.x, u_arc.y, clamp(v / u_scale.x, 0.0, 1.0)); }
/* a radial tick at value v: r0..r1, half width hw; soft adds a glow falloff that wide */
float tick(float v, float ang, float r, float r0, float r1, float hw, float soft) {
    float off = abs(ang - angleOf(v)) * DEG * r;
    float a = soft > 0.0 ? clamp((hw + soft - off) / soft, 0.0, 1.0) : clamp(hw - off + 0.5, 0.0, 1.0);
    return a * span(r, r0 - soft, r1 + soft);
}
/* the needle's blade at offset d from the pivot: coverage (soft: a blurred edge that wide) */
float blade(vec2 d, float soft) {
    float na = angleOf(u_value) * DEG;
    vec2 dir = vec2(sin(na), -cos(na)), perp = vec2(cos(na), sin(na));
    float along = dot(d, dir), side = abs(dot(d, perp));
    float len = u_needle_dim.x, tail = u_needle_dim.y;
    float hw = along >= 0.0 ? mix(u_needle_dim.z, u_needle_dim.w, clamp(along / len, 0.0, 1.0)) * 0.5 : u_needle_dim.z * 0.5;
    float s = max(soft, 0.5);
    return clamp((hw - side) / s + 0.5, 0.0, 1.0) * clamp((along + tail) / s + 0.5, 0.0, 1.0) * clamp((len - along) / s + 0.5, 0.0, 1.0);
}

void main() {
    vec2 d = (v_uv - 0.5) * u_size;
    float r = length(d);
    float k = u_look2.y;
    float Ro = u_size.x * 0.5 - 2.0, bw = u_look2.x, R = Ro - bw;
    float disc = clamp(Ro - r + 0.5, 0.0, 1.0);
    if (disc <= 0.0) { gl_FragColor = vec4(0.0); return; }
    float ang = atan(d.x, -d.y) / DEG;
    float a0 = min(u_arc.x, u_arc.y), a1 = max(u_arc.x, u_arc.y);

    /* the face: lighter in the middle, deeper towards the rim, fine machined rings */
    float f = r / R;
    vec3 col = mix(u_face0, u_face1, smoothstep(0.15, 1.0, f));
    col *= 1.0 - 0.38 * smoothstep(0.78, 1.0, f);
    col *= 1.0 + 0.018 * sin(r * 2.1);

    float v = (clamp(ang, a0, a1) - u_arc.x) / (u_arc.y - u_arc.x) * u_scale.x;
    bool inArc = ang >= a0 - 3.0 && ang <= a1 + 3.0;
    /* the value arc: a lit band from the start to the reading, brighter towards the needle */
    if (u_look.z > 0.5 && inArc) {
        float rr0 = R - u_look.w - 8.0 * k, rr1 = R - u_look.w;
        float frac = clamp(v / max(u_value, 0.001), 0.0, 1.0);
        float lit = (v <= u_value ? 1.0 : 0.0) * span(r, rr0, rr1);
        col = mix(col, u_minor * 0.35, span(r, rr0, rr1) * 0.5);
        col = mix(col, u_accent * (0.45 + 0.55 * frac), lit);
        col += u_accent * 0.25 * (v <= u_value ? 1.0 : 0.0) * clamp(1.0 - abs(r - (rr0 + rr1) * 0.5) / (14.0 * k), 0.0, 1.0) * frac;
    }
    if (inArc) {
        float vm = clamp(floor(v / u_scale.z + 0.5) * u_scale.z, 0.0, u_scale.x);
        float vM = clamp(floor(v / u_scale.y + 0.5) * u_scale.y, 0.0, u_scale.x);
        /* the red zone */
        if (u_scale.w < u_scale.x) {
            float zone = clamp((v - u_scale.w) / u_scale.x * (a1 - a0) * DEG * r + 0.5, 0.0, 1.0);
            col = mix(col, u_red, zone * span(r, R - 34.0 * k, R - 14.0 * k));
        }
        /* backlight round the ticks */
        float gl = max(tick(vM, ang, r, R - 46.0 * k, R - 14.0 * k, 3.0 * k, 7.0 * k), tick(vm, ang, r, R - 30.0 * k, R - 14.0 * k, 1.5 * k, 5.0 * k) * 0.6);
        col += u_glow * gl * u_look.x * 0.35;
        col = mix(col, u_minor, tick(vm, ang, r, R - 30.0 * k, R - 14.0 * k, 1.4 * k, 0.0));
        col = mix(col, vM >= u_scale.w - 0.001 && u_scale.w < u_scale.x ? u_red : u_tick, tick(vM, ang, r, R - 46.0 * k, R - 14.0 * k, 3.0 * k, 0.0));
    }
    /* the numerals, upright, at the nearest major tick, with their backlight */
    if (u_arc.z > 0.0) {
        float vk = clamp(floor(v / u_scale.y + 0.5) * u_scale.y, 0.0, u_scale.x);
        float ak = angleOf(vk) * DEG;
        vec2 pc = vec2(sin(ak), -cos(ak)) * u_arc.w;
        float h = u_arc.z, adv = u_digit_adv;
        float n = vk >= 99.5 ? 3.0 : vk >= 9.5 ? 2.0 : 1.0;
        vec2 q = (d - pc) / h;
        float x = q.x + n * adv * 0.5;
        float i = floor(x / adv);
        if (i >= 0.0 && i < n) {
            float s = sdf(digitOf(vk, i, n), vec2(x - (i + 0.5) * adv, q.y + 0.5));
            float ink = smoothstep(0.5 - 2.0 / h, 0.5 + 2.0 / h, s);
            float halo = smoothstep(0.22, 0.5, s) * (1.0 - ink);
            bool red = vk >= u_scale.w - 0.001 && u_scale.w < u_scale.x;
            col += (red ? u_red : u_glow) * halo * u_look.x * 0.55;
            col = mix(col, red ? u_red : u_num, ink);
        }
    }
    /* the needle: its shadow on the face, a glow, the blade (the tail darker) */
    {
        float sh = blade(d - vec2(5.0, 8.0) * k, 7.0 * k);
        col *= 1.0 - 0.55 * sh * u_look2.z;
        float na = angleOf(u_value) * DEG;
        float along = dot(d, vec2(sin(na), -cos(na)));
        col += u_needle * 0.45 * blade(d, 6.0 * k) * (along > 0.0 ? 1.0 : 0.3);
        float b = blade(d, 0.0);
        vec3 nc = along >= 0.0 ? mix(u_needle * 0.8, u_needle * 1.15, clamp(along / u_needle_dim.x, 0.0, 1.0)) : u_needle * 0.35;
        col = mix(col, nc, b);
    }
    /* the hub: a metal cap, lit from the top left */
    {
        float hr = 34.0 * k;
        float lit = 0.5 + 0.5 * dot(d / max(r, 1.0), vec2(-0.6, -0.8));
        col = mix(col, mix(u_bezel2, u_bezel, lit * 0.8 + 0.1), clamp(hr - r + 0.5, 0.0, 1.0));
        col = mix(col, mix(u_hub, u_hub * 1.6, (1.0 - r / hr) * 0.6), clamp(hr * 0.78 - r + 0.5, 0.0, 1.0));
    }
    /* the bezel: a metal ring, its light following the angle (brushed), a bevel across it */
    if (r > R - 1.0) {
        float t = clamp((r - R) / bw, 0.0, 1.0);
        float sheen = 0.5 + 0.5 * cos(2.0 * (ang + 40.0) * DEG);
        float bevel = sin(t * 3.14159);
        vec3 m = mix(u_bezel2, u_bezel, clamp(sheen * u_look.y + bevel * 0.35 + (1.0 - u_look.y) * 0.6, 0.0, 1.0));
        m *= 0.85 + 0.15 * (1.0 - t);
        col = mix(col, m, clamp(r - R + 0.5, 0.0, 1.0));
        col = mix(col, u_bezel2 * 0.4, span(r, R - 2.0, R));          /* the dark seam inside it */
    }
    /* glass: a faint reflection across the upper left of the face */
    col += vec3(1.0) * u_look2.w * 0.05 * smoothstep(0.1, 0.7, dot(d / R, vec2(-0.55, -0.83))) * clamp(R - r, 0.0, 1.0);
    gl_FragColor = vec4(col, disc);
}`;

/**
 * A gauge along an arc of a circle: a track, the fill from the start to u_value (0..1) in a gradient, red
 * from u_red, a glowing tip, ticks and numerals outside it. Transparent elsewhere.
 *   u_geo     the circle's centre (px in this layer, may be outside it), radius, the band's thickness; radius 0:
 *             a straight bar instead (x: its inset from each end, y: its centre line, w: its thickness;
 *             u_span.x < 0: filled from the right)
 *   u_span    start and end angle, segments (0: solid), gap (of a segment)
 *   u_marks   major marks (0: none), numeral step (the value at each mark), numeral height px (0: none),
 *             numeral distance px from the band's centre line (- inside, + outside)
 */
const BAND_FS = `#version 100
${HIGHP}${COMMON}${GLYPH}
uniform vec2 u_size;
uniform vec4 u_geo;
uniform vec4 u_span;
uniform vec4 u_marks;
uniform float u_value;
uniform float u_red;
uniform float u_soft;              /* 0: glows as drawn, 1: none (a quieter look) */
uniform float u_digit_adv;
uniform vec3 u_track;
uniform vec3 u_fill0;
uniform vec3 u_fill1;
uniform vec3 u_redc;
uniform vec3 u_tip;
uniform vec3 u_tick;
uniform vec3 u_num;
varying vec2 v_uv;
void main() {
    vec2 p = v_uv * u_size;
    if (u_geo.z <= 0.0) {
        /* a straight capsule along x: inset u_geo.x each end, u_geo.w thick, centred on y u_geo.y; filled with a
         * gradient to u_value, a glow round the fill, a marker at u_red (from there the fill turns red);
         * segmented when u_span.z > 0; filled from the right when u_span.x < 0 */
        float x0 = u_geo.x, len = u_size.x - 2.0 * u_geo.x, T = u_geo.w, r = T * 0.5;
        float t = (p.x - x0) / len;
        if (u_span.x < 0.0) t = 1.0 - t;
        float cx = clamp(p.x, x0 + r, x0 + len - r);
        float dist = length(vec2(p.x - cx, p.y - u_geo.y)) - r;            /* < 0 inside the capsule */
        vec4 acc = vec4(0.0);
        float v = clamp(u_value, 0.0, 1.0);
        float fx = u_span.x < 0.0 ? x0 + len * (1.0 - v) : x0 + len * v;   /* the fill's edge */
        float lit = u_span.x < 0.0 ? clamp(p.x - fx + 0.5, 0.0, 1.0) : clamp(fx - p.x + 0.5, 0.0, 1.0);
        vec3 fc = mix(u_fill0, u_fill1, clamp(t / max(v, 0.001), 0.0, 1.0));
        if (t >= u_red) fc = u_redc;
        /* the glow round the fill, under everything */
        float gl = exp(-max(dist, 0.0) * max(dist, 0.0) / (T * T * 0.6)) * (dist > 0.0 ? 1.0 : 0.0) * lit;
        acc = over(acc, fc, gl * 0.35 * (1.0 - u_soft) * (v > 0.003 ? 1.0 : 0.0));
        float seg = 1.0;
        if (u_span.z > 0.0) { float sl = len / u_span.z, sx = fract(t * u_span.z) * sl, g = sl * u_span.w * 0.5; seg = span(sx, g, sl - g); }
        float body = clamp(0.5 - dist, 0.0, 1.0) * seg;
        float across = clamp(1.0 - abs(p.y - u_geo.y) / r, 0.0, 1.0);
        acc = over(acc, u_track * (0.85 + 0.3 * across), body);
        acc = over(acc, fc * (0.8 + 0.35 * across), body * lit * (v > 0.003 ? 1.0 : 0.0));
        /* the warning marker */
        if (u_red < 1.0) {
            float mx = u_span.x < 0.0 ? x0 + len * (1.0 - u_red) : x0 + len * u_red;
            acc = over(acc, u_redc, clamp(1.2 - abs(p.x - mx) + 0.5, 0.0, 1.0) * span(p.y, u_geo.y - r - 3.0, u_geo.y + r + 3.0));
        }
        float dt = length(p - vec2(fx, u_geo.y));
        acc = over(acc, u_tip, exp(-dt * dt / (T * T * 0.7)) * 0.75 * (1.0 - u_soft) * (v > 0.003 ? 1.0 : 0.0));
        gl_FragColor = acc;
        return;
    }
    vec2 d = p - u_geo.xy;
    float r = length(d), R = u_geo.z, T = u_geo.w;
    float ang = atan(d.x, -d.y) / DEG;
    float a0 = u_span.x, a1 = u_span.y, sweep = a1 - a0;
    /* angle relative to the start, unwrapped towards the sweep */
    float da = ang - a0;
    if (sweep > 0.0 && da < -180.0) da += 360.0;
    if (sweep > 0.0 && da > 180.0 + sweep) da -= 360.0;
    if (sweep < 0.0 && da > 180.0) da -= 360.0;
    if (sweep < 0.0 && da < -180.0 + sweep) da += 360.0;
    float t = da / sweep;
    float lenPx = abs(sweep) * DEG * r;
    vec4 acc = vec4(0.0);

    float inBand = span(r, R - T * 0.5, R + T * 0.5) * span(t * lenPx, 0.0, lenPx);
    {
        /* a soft glow round the lit part, under the band */
        float outside = abs(r - R) - T * 0.5;
        vec3 hc = t >= u_red ? u_redc : mix(u_fill0, u_fill1, clamp(t / max(u_value, 0.001), 0.0, 1.0));
        float halo = outside > 0.0 ? exp(-outside * outside / (T * T * 0.35)) : 0.0;
        acc = over(acc, hc, halo * 0.32 * (1.0 - u_soft) * clamp((u_value - t) * lenPx + 0.5, 0.0, 1.0) * span(t * lenPx, 0.0, lenPx) * (u_value > 0.003 ? 1.0 : 0.0));
    }
    if (inBand > 0.0) {
        float seg = 1.0;
        if (u_span.z > 0.0) {
            float sl = lenPx / u_span.z, sx = fract(t * u_span.z) * sl, g = sl * u_span.w * 0.5;
            seg = span(sx, g, sl - g);
        }
        float lit = clamp((u_value - t) * lenPx + 0.5, 0.0, 1.0);
        vec3 fc = mix(u_fill0, u_fill1, clamp(t / max(u_value, 0.001), 0.0, 1.0));
        if (t >= u_red) fc = u_redc;
        /* across the band: brighter at its middle */
        float across = 1.0 - abs(r - R) / (T * 0.5);
        vec3 c = mix(u_track * (t >= u_red ? 1.6 : 1.0), fc * (0.75 + 0.35 * across), lit);
        acc = over(acc, c, inBand * seg);
    }
    /* the tip's glow */
    {
        float ta = (a0 + sweep * clamp(u_value, 0.0, 1.0)) * DEG;
        vec2 tp = u_geo.xy + vec2(sin(ta), -cos(ta)) * R;
        float dist = length(p - tp);
        float g = exp(-dist * dist / (T * T * 0.9)) * (u_value > 0.003 ? 1.0 : 0.0);
        acc = over(acc, u_tip, g * 0.85 * (1.0 - u_soft * 0.8));
    }
    /* major marks outside the band, numerals beside them */
    if (u_marks.x > 0.0) {
        float m = floor(clamp(t, 0.0, 1.0) * u_marks.x + 0.5);
        float tm = m / u_marks.x;
        float off = abs(t - tm) * lenPx;
        float r0 = R + T * 0.5 + 4.0, r1 = R + T * 0.5 + 14.0;
        if (u_marks.w < 0.0) { r0 = R - T * 0.5 - 14.0; r1 = R - T * 0.5 - 4.0; }
        acc = over(acc, u_tick, clamp(1.6 - off + 0.5, 0.0, 1.0) * span(r, r0, r1));
        if (u_marks.z > 0.0) {
            float vk = m * u_marks.y;
            float am = (a0 + sweep * tm) * DEG;
            vec2 pc = u_geo.xy + vec2(sin(am), -cos(am)) * (R + u_marks.w);
            float h = u_marks.z, adv = u_digit_adv;
            float n = vk >= 99.5 ? 3.0 : vk >= 9.5 ? 2.0 : 1.0;
            vec2 q = (p - pc) / h;
            float x = q.x + n * adv * 0.5;
            float i = floor(x / adv);
            if (i >= 0.0 && i < n) {
                float s = sdf(digitOf(vk, i, n), vec2(x - (i + 0.5) * adv, q.y + 0.5));
                acc = over(acc, tm >= u_red ? u_redc : u_num, smoothstep(0.5 - 2.0 / h, 0.5 + 2.0 / h, s));
            }
        }
    }
    gl_FragColor = acc;
}`;

/**
 * A line of up to 32 glyphs, the height of the layer, in u_color, with an optional glow (u_glow: colour,
 * strength 0..1): their codes (u_text) and centres (u_x) come from font.js line(), so each glyph keeps its
 * own width.
 */
const TEXT_FS = `#version 100
${HIGHP}${GLYPH}
uniform vec2 u_size;
uniform vec4 u_text[8];           /* glyph codes, 4 to a vec4, -1 none (up to 32) */
uniform vec4 u_x[8];              /* each glyph's centre, glyph heights from the left (font.js line) */
uniform vec4 u_color;
uniform vec4 u_glow;
varying vec2 v_uv;
void main() {
    float h = u_size.y;
    float x = v_uv.x * u_size.x / h;
    /* the two glyphs whose centres are nearest, the more inked of them: a wide letter beside a narrow one
       (the m of 'mi') reaches past the half-way point between their centres */
    float best = 1e4, code = -1.0, cx = 0.0, best2 = 1e4, code2 = -1.0, cx2 = 0.0;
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
    float s = max(sdf(code, vec2(x - cx, v_uv.y)), sdf(code2, vec2(x - cx2, v_uv.y)));
    float ink = smoothstep(0.5 - 2.0 / h, 0.5 + 2.0 / h, s);
    float halo = smoothstep(0.18, 0.5, s) * (1.0 - ink) * u_glow.a;
    float a = ink * u_color.a + halo * 0.7;
    vec3 c = a > 0.0 ? (u_color.rgb * ink * u_color.a + u_glow.rgb * halo * 0.7) / a : u_color.rgb;
    gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
}`;


/**
 * The centre's background: a vertical gradient, a soft glow of the accent colour behind the top, a faint grid
 * of dots and a vignette.
 *   u_look    accent glow 0..1, dots 0..1, vignette 0..1, dot spacing px
 */
const BG_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform vec4 u_look;
uniform float u_feather;           /* px at the left and right edges fading to see-through */
uniform vec3 u_top;
uniform vec3 u_bottom;
uniform vec3 u_accent;
varying vec2 v_uv;
void main() {
    vec2 p = v_uv * u_size;
    vec3 col = mix(u_top, u_bottom, v_uv.y);
    vec2 g = (p - vec2(u_size.x * 0.5, 40.0)) / vec2(u_size.x * 0.32, 120.0);
    col += u_accent * u_look.x * 0.16 * exp(-dot(g, g));
    vec2 c = fract(p / u_look.w) - 0.5;
    col += vec3(1.0) * u_look.y * 0.035 * clamp(1.6 - length(c) * u_look.w, 0.0, 1.0);
    vec2 v = (v_uv - 0.5) * vec2(1.0, 1.4);
    col *= 1.0 - u_look.z * 0.55 * smoothstep(0.35, 0.8, length(v));
    float a = u_feather > 0.0 ? smoothstep(0.0, u_feather, min(p.x, u_size.x - p.x)) : 1.0;
    gl_FragColor = vec4(col, a);
}`;

/**
 * A small icon, drawn from shapes: u_icon picks it (0 thermometer, 1 oil drop, 2 gear, 3 air, 4 fuel pump,
 * 5 turbo, 6 battery, 7 bolt, 8 steering wheel, 9 stopwatch, 10 car, 11 engine, 12 snowflake, 13 gauge).
 */
const ICON_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform float u_icon;
uniform float u_line;              /* 0: filled; > 0: outlined, this many px wide */
uniform vec4 u_color;
varying vec2 v_uv;
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float seg(vec2 p, vec2 a, vec2 b, float r) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
float ring(vec2 p, float r, float w) { return abs(length(p) - r) - w; }
void main() {
    vec2 p = (v_uv - 0.5) * 2.0;
    p.y = -p.y;                                   /* y up, -1..1 */
    float px = 2.0 / u_size.y, d = 1e3, id = floor(u_icon + 0.5);
    if (id < 0.5) { d = min(length(p - vec2(0.0, -0.55)) - 0.3, seg(p, vec2(0.0, -0.4), vec2(0.0, 0.7), 0.13)); d = max(d, -seg(p, vec2(0.0, -0.1), vec2(0.0, 0.62), 0.04)); }
    else if (id < 1.5) { vec2 q = p - vec2(0.0, -0.22); d = max(length(q) - 0.52, -(q.y - 0.0) - 1.0); d = min(d, max(abs(p.x) * 1.35 + (p.y - 0.85) * 0.75, -p.y + 0.0)); }
    else if (id < 2.5) { float a = atan(p.y, p.x), r = length(p); float tooth = step(0.5, fract(a / 6.2832 * 8.0)); d = max(r - 0.62 - 0.2 * tooth, -(r - 0.24)); }
    else if (id < 3.5) { d = min(min(seg(p, vec2(-0.8, 0.4), vec2(0.5, 0.4), 0.09), seg(p, vec2(-0.8, 0.0), vec2(0.8, 0.0), 0.09)), seg(p, vec2(-0.8, -0.4), vec2(0.3, -0.4), 0.09)); d = min(d, ring(p - vec2(0.5, 0.6), 0.2, 0.09) + step(0.6, p.y) * 0.0); }
    else if (id < 4.5) { d = min(box(p - vec2(-0.2, -0.05), vec2(0.42, 0.8), 0.1), seg(p, vec2(0.25, 0.3), vec2(0.7, 0.0), 0.08)); d = min(d, seg(p, vec2(0.7, 0.0), vec2(0.7, -0.6), 0.08)); d = max(d, -box(p - vec2(-0.2, 0.35), vec2(0.24, 0.2), 0.04)); }
    else if (id < 5.5) { float a = atan(p.y, p.x), r = length(p); float sp = fract((a / 6.2832) * 3.0 + r * 0.9); d = max(r - 0.85, -(r - 0.18)); d = max(d, -(abs(sp - 0.5) - 0.32) * r * 2.0); d = min(d, ring(p, 0.85, 0.07)); }
    else if (id < 6.5) { d = min(ring(vec2(box(p, vec2(0.85, 0.5), 0.12), 0.0), 0.0, 0.08), box(p - vec2(0.93, 0.0), vec2(0.07, 0.2), 0.03)); d = min(d, box(p - vec2(-0.3, 0.0), vec2(0.4, 0.3), 0.05)); }
    else if (id < 7.5) { vec2 a = vec2(0.15, 0.95), b = vec2(-0.45, -0.05), c = vec2(0.05, -0.05), e = vec2(-0.15, -0.95), f = vec2(0.45, 0.05), g = vec2(-0.05, 0.05);
        d = min(min(seg(p, a, b, 0.09), seg(p, b, f, 0.09)), seg(p, f, e, 0.09)); d = min(d, seg(p, c, g, 0.09)); }
    else if (id < 8.5) { d = min(ring(p, 0.78, 0.1), length(p) - 0.2); d = min(d, min(seg(p, vec2(-0.75, 0.05), vec2(0.75, 0.05), 0.08), seg(p, vec2(0.0, 0.0), vec2(0.0, -0.75), 0.08))); }
    else if (id < 9.5) { d = min(ring(p - vec2(0.0, -0.1), 0.72, 0.1), box(p - vec2(0.0, 0.85), vec2(0.18, 0.08), 0.03)); d = min(d, seg(p, vec2(0.0, -0.1), vec2(0.3, 0.25), 0.08)); }
    else if (id < 10.5) { d = min(box(p - vec2(0.0, -0.05), vec2(0.9, 0.32), 0.18), box(p - vec2(0.05, 0.35), vec2(0.5, 0.25), 0.14)); d = max(d, -min(length(p - vec2(-0.5, -0.4)) - 0.22, length(p - vec2(0.5, -0.4)) - 0.22)); d = min(d, min(ring(p - vec2(-0.5, -0.4), 0.16, 0.06), ring(p - vec2(0.5, -0.4), 0.16, 0.06))); }
    else if (id < 11.5) { d = min(box(p, vec2(0.6, 0.42), 0.08), box(p - vec2(0.0, 0.55), vec2(0.3, 0.1), 0.03)); d = min(d, min(box(p - vec2(-0.75, 0.0), vec2(0.12, 0.2), 0.03), box(p - vec2(0.75, 0.1), vec2(0.12, 0.25), 0.03))); d = max(d, -box(p - vec2(0.0, 0.0), vec2(0.35, 0.18), 0.04)); }
    else if (id < 12.5) { float a = atan(p.y, p.x); float k = mod(a + 0.2618, 1.0472) - 0.5236; vec2 q = length(p) * vec2(cos(k), sin(k)); d = seg(q, vec2(0.0), vec2(0.85, 0.0), 0.08); d = min(d, seg(q, vec2(0.55, 0.0), vec2(0.75, 0.2), 0.06)); }
    else { d = max(ring(p - vec2(0.0, -0.15), 0.8, 0.1), -(p.y + 0.35)); d = min(d, seg(p, vec2(0.0, -0.15), vec2(0.45, 0.35), 0.08)); d = min(d, length(p - vec2(0.0, -0.15)) - 0.14); }
    float a = u_line > 0.0 ? clamp(0.5 - (abs(d) - u_line * px * 0.5) / px, 0.0, 1.0) : clamp(0.5 - d / px, 0.0, 1.0);
    gl_FragColor = vec4(u_color.rgb, u_color.a * a);
}`;

/**
 * A trend line: up to 64 samples (u_hist, 0..1 each, -1 none, oldest first; u_count of them), drawn across
 * the layer with a glow and the area under it filled, the last sample marked.
 */
const SPARK_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform vec4 u_hist[16];
uniform float u_count;
uniform vec3 u_line;
uniform vec3 u_fill;
varying vec2 v_uv;
float sampleAt(float i) {
    float slot = floor(i / 4.0), lane = i - slot * 4.0;
    vec4 v = u_hist[0];
    for (int k = 1; k < 16; k++) if (float(k) == slot) v = u_hist[k];
    return lane < 0.5 ? v.x : lane < 1.5 ? v.y : lane < 2.5 ? v.z : v.w;
}
void main() {
    if (u_count < 2.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = v_uv * u_size;
    float pad = 4.0, h = u_size.y - 2.0 * pad;
    float f = clamp(v_uv.x, 0.0, 1.0) * (u_count - 1.0), i = floor(f);
    float a = sampleAt(i), b = sampleAt(min(i + 1.0, u_count - 1.0));
    if (a < 0.0 || b < 0.0) { gl_FragColor = vec4(0.0); return; }
    float yv = pad + h * (1.0 - mix(a, b, f - i));
    float slope = (b - a) * h / (u_size.x / (u_count - 1.0));
    float dist = abs(p.y - yv) / sqrt(1.0 + slope * slope);
    vec4 acc = vec4(0.0);
    acc = over(acc, u_fill, (p.y > yv ? 1.0 : 0.0) * 0.28 * (1.0 - (p.y - yv) / max(1.0, u_size.y - yv)));
    acc = over(acc, u_line, exp(-dist * dist / 18.0) * 0.35);
    acc = over(acc, u_line, clamp(1.4 - dist, 0.0, 1.0));
    float last = sampleAt(u_count - 1.0);
    float dl = length(p - vec2(u_size.x - 1.0, pad + h * (1.0 - last)));
    acc = over(acc, u_line, clamp(3.5 - dl, 0.0, 1.0));
    gl_FragColor = acc;
}`;

/**
 * The car from above for the xDrive split: body, glasshouse, wheels, the axles lit by their share and the
 * torque flowing from the gearbox to each axle (chevrons moving at a speed set by the share, on the
 * renderer's clock: nothing is sent to move them).
 *   u_value   the rear share 0..1 (u_valid 0: no data, nothing lit)
 */
const CAR_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_value;
uniform float u_valid;
uniform vec3 u_body;
uniform vec3 u_edge;
uniform vec3 u_accent;
uniform vec3 u_wheel;
varying vec2 v_uv;
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
    vec2 p = (v_uv - 0.5) * u_size;               /* px from the centre, y down (front at the top) */
    float W = u_size.x, H = u_size.y;
    float rear = clamp(u_value, 0.0, 1.0) * u_valid, front = (1.0 - clamp(u_value, 0.0, 1.0)) * u_valid;
    vec4 acc = vec4(0.0);
    float fy = -H * 0.30, ry = H * 0.30, track = W * 0.30;
    /* the axles, lit by their share, with a glow */
    float fa = box(p - vec2(0.0, fy), vec2(track, 5.0), 5.0), ra = box(p - vec2(0.0, ry), vec2(track, 5.0), 5.0);
    acc = over(acc, u_accent, exp(-max(fa, 0.0) * max(fa, 0.0) / 120.0) * front * 0.6);
    acc = over(acc, u_accent, exp(-max(ra, 0.0) * max(ra, 0.0) / 120.0) * rear * 0.6);
    /* the body: wider at the back, rounded at both ends */
    float taper = mix(0.86, 1.0, clamp((p.y + H * 0.45) / (H * 0.9), 0.0, 1.0));
    float bd = box(vec2(p.x / taper, p.y), vec2(W * 0.24, H * 0.46), W * 0.12);
    acc = over(acc, mix(u_body * 1.25, u_body * 0.75, v_uv.y), clamp(0.5 - bd, 0.0, 1.0));
    acc = over(acc, u_edge, clamp(1.6 - abs(bd), 0.0, 1.0) * 0.9);
    /* the glasshouse */
    float gd = box(p - vec2(0.0, H * 0.02), vec2(W * 0.17, H * 0.2), W * 0.07);
    acc = over(acc, mix(u_edge * 0.55, u_body * 0.6, v_uv.y), clamp(0.5 - gd, 0.0, 1.0) * 0.9);
    /* the drive shaft and the torque flowing out of the gearbox (just behind the front axle) to each axle */
    float gy = fy + H * 0.12;
    float shaft = abs(p.x) - 3.0;
    if (shaft < 6.0) {
        float toFront = p.y < gy ? 1.0 : 0.0, share = toFront > 0.5 ? front : rear;
        float dir = toFront > 0.5 ? -1.0 : 1.0;
        float s = fract((p.y - gy) * dir / 22.0 - u_time * (0.4 + 2.4 * share));
        float chev = clamp(1.0 - abs(s - 0.5 - abs(p.x) / 22.0) * 7.0, 0.0, 1.0);
        float within = toFront > 0.5 ? span(p.y, fy, gy) : span(p.y, gy, ry);
        acc = over(acc, u_edge * 0.6, clamp(0.5 - shaft, 0.0, 1.0) * within * 0.6);
        acc = over(acc, u_accent, chev * share * within * clamp(1.0 - abs(p.x) / 8.0, 0.0, 1.0));
    }
    acc = over(acc, u_accent * 0.9, clamp(0.5 - fa, 0.0, 1.0) * (0.25 + 0.75 * front));
    acc = over(acc, u_accent * 0.9, clamp(0.5 - ra, 0.0, 1.0) * (0.25 + 0.75 * rear));
    /* the wheels, their rims catching the axle's light */
    for (int i = 0; i < 4; i++) {
        float sx = i == 0 || i == 2 ? -1.0 : 1.0, ax = i < 2 ? fy : ry, lit = i < 2 ? front : rear;
        float wd = box(p - vec2(sx * (track + 12.0), ax), vec2(13.0, 30.0), 7.0);
        acc = over(acc, u_wheel, clamp(0.5 - wd, 0.0, 1.0));
        acc = over(acc, mix(u_edge, u_accent, lit), clamp(1.4 - abs(wd), 0.0, 1.0));
    }
    gl_FragColor = acc;
}`;

/**
 * The shift light: u_count round lights in a row, lit up to u_value (0..1), green, then yellow, then red; at
 * the shift point (u_flash 1) all of them red and blinking on the renderer's clock.
 */
const LEDS_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_value;
uniform float u_count;
uniform float u_flash;
uniform float u_soft;
uniform float u_shape;             /* 0: round lights, 1: thin segments */
uniform vec3 u_off;
uniform vec3 u_green;
uniform vec3 u_yellow;
uniform vec3 u_red;
varying vec2 v_uv;
void main() {
    vec2 p = v_uv * u_size;
    float cell = u_size.x / u_count, i = floor(p.x / cell), f = (i + 0.5) / u_count;
    vec2 c = vec2((i + 0.5) * cell, u_size.y * 0.5);
    float r = min(cell * 0.32, u_size.y * 0.3), d = length(p - c);
    if (u_shape > 0.5) {
        /* thin segments instead of round lights: d measured to a slim rounded bar, its "radius" half its height */
        vec2 q = abs(p - c) - vec2(cell * 0.36 - 2.0, 0.0);
        r = max(2.0, u_size.y * 0.16);
        d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    }
    bool on = f <= u_value || u_flash > 0.5;
    vec3 col = f < 0.5 ? u_green : f < 0.8 ? u_yellow : u_red;
    if (u_flash > 0.5) col = u_red;
    float blink = u_flash > 0.5 ? 1.0 - step(0.5, fract(u_time * 7.0)) : 1.0;
    vec4 acc = vec4(0.0);
    float lit = on ? blink : 0.0;
    /* the glow, faded out before the light's own cell ends so the lights don't sit in squares */
    float fade = smoothstep(cell * 0.5, cell * 0.28, abs(p.x - c.x)) * smoothstep(u_size.y * 0.5, u_size.y * 0.25, abs(p.y - c.y));
    acc = over(acc, col, exp(-max(d - r, 0.0) * max(d - r, 0.0) / (r * r * 0.5)) * 0.6 * (1.0 - u_soft * 0.7) * lit * fade);
    acc = over(acc, mix(u_off, col * (1.0 + 0.25 * (1.0 - d / r)), lit), clamp(r - d + 0.5, 0.0, 1.0));
    acc = over(acc, u_off * 1.8, clamp(1.2 - abs(d - r), 0.0, 1.0) * (1.0 - lit));
    gl_FragColor = acc;
}`;

/*
 * Freedom (layout_freedom.js): the waving flag, the eagles and the fireworks. Each animates on the renderer's own
 * clock (u_time): nothing is sent to move them. Small loops, no uniform arrays (a merged shader with big arrays
 * once rebooted the KOMBI).
 */
const HASH = `
float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
`;

/**
 * The stars and stripes, waving, dimmed under the readings.
 *   u_dim     the flag's brightness 0..1
 *   u_red, u_white, u_blue
 */
const FLAG_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_dim;
uniform vec3 u_red;
uniform vec3 u_white;
uniform vec3 u_blue;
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
    float t = u_time;
    /* the wave: the cloth's rise and its light */
    float w = sin(p.x * 0.006 - t * 1.4 + p.y * 0.002);
    p.y += w * 10.0;
    float shade = 0.72 + 0.28 * sin(p.x * 0.006 - t * 1.4 + 0.9 + p.y * 0.002);
    float sh = u_size.y / 13.0;
    float stripe = mod(floor(p.y / sh), 2.0);           /* 0: red, 1: white */
    vec3 col = stripe < 0.5 ? u_red : u_white * 0.55;
    /* the canton: 7 stripes deep, 0.4 of the width, 50 stars */
    if (p.x < u_size.x * 0.4 && p.y < sh * 7.0) {
        col = u_blue;
        vec2 cs = vec2(u_size.x * 0.4 / 12.0, sh * 7.0 / 10.0);
        vec2 c = floor(p / cs), f = (fract(p / cs) - 0.5) * cs;
        float on = mod(c.x + c.y, 2.0) < 0.5 ? 1.0 : 0.0;
        float d = star5(f * vec2(1.0, -1.0), min(cs.x, cs.y) * 0.42, 0.45);
        float twinkle = 0.75 + 0.25 * sin(t * 3.0 + c.x * 1.7 + c.y * 2.3);
        col = mix(col, u_white * twinkle, clamp(0.5 - d, 0.0, 1.0) * on);
    }
    gl_FragColor = vec4(col * shade * u_dim, 1.0);
}`;

/**
 * Bald eagles flying across: two, at their own speeds and heights, wings beating.
 *   u_body, u_head (and tail), u_beak, u_rim (a light edge, to read on the dark flag)
 */
const EAGLE_FS = `#version 100
${HIGHP}${COMMON}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec3 u_body;
uniform vec3 u_head;
uniform vec3 u_beak;
uniform vec3 u_rim;
varying vec2 v_uv;
float seg(vec2 p, vec2 a, vec2 b, float ra, float rb) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h) - mix(ra, rb, h);
}
float ell(vec2 p, vec2 r) { return (length(p / r) - 1.0) * min(r.x, r.y); }
void main() {
    vec2 p = v_uv * u_size;
    vec4 acc = vec4(0.0);
    for (int i = 0; i < 2; i++) {
        float fi = float(i);
        float speed = 0.045 + 0.02 * fi, sc = 1.7 - 0.45 * fi;   /* the near one bigger */
        float x = fract(u_time * speed + fi * 0.47) * (u_size.x + 520.0) - 260.0;
        float y = u_size.y * (0.42 + 0.22 * fi) + sin(u_time * 0.8 + fi * 2.0) * 10.0;
        vec2 q = (p - vec2(x, y)) / sc;
        if (abs(q.x) > 130.0 || abs(q.y) > 110.0) continue;   /* (in the eagle's own units) */
        float flap = sin(u_time * 5.0 + fi * 1.3);
        /* the wings: the far one darker, from the shoulders to the tips, primaries spread */
        vec2 tipN = vec2(-30.0 + 18.0 * flap, -82.0 * flap - 12.0), tipF = vec2(-22.0 + 14.0 * flap, -64.0 * flap - 6.0);
        float wf = seg(q, vec2(4.0, -2.0), tipF, 15.0, 3.0);
        float wn = min(seg(q, vec2(-2.0, 0.0), tipN, 17.0, 3.0), min(seg(q, vec2(-2.0, 0.0), tipN + vec2(-14.0, 6.0), 12.0, 2.0), seg(q, vec2(-2.0, 0.0), tipN + vec2(10.0, 8.0), 12.0, 2.0)));
        float body = ell(q - vec2(0.0, 4.0), vec2(42.0, 13.0));
        float tail = seg(q, vec2(-36.0, 5.0), vec2(-62.0, 9.0), 8.0, 11.0);
        float head = length(q - vec2(44.0, -2.0)) - 11.0;
        float beak = seg(q, vec2(50.0, 0.0), vec2(62.0, 4.0), 4.0, 1.0);
        float eye = length(q - vec2(48.0, -5.0)) - 1.6;
        float dark = min(min(body, wn), wf);
        acc = over(acc, u_rim, clamp(1.5 - abs(min(dark, min(head, tail))), 0.0, 1.0) * 0.55);
        acc = over(acc, u_body * 0.7, clamp(0.5 - wf, 0.0, 1.0));
        acc = over(acc, u_body, clamp(0.5 - min(body, wn), 0.0, 1.0));
        acc = over(acc, u_head, clamp(0.5 - min(head, tail), 0.0, 1.0));
        acc = over(acc, u_beak, clamp(0.5 - beak, 0.0, 1.0));
        acc = over(acc, vec3(0.05), clamp(0.5 - eye, 0.0, 1.0));
    }
    gl_FragColor = acc;
}`;

/**
 * Fireworks: three bursts in turn, each a rising trail, a flash and 14 sparks falling and fading, in red,
 * white or blue.
 *   u_red, u_white, u_blue; u_value: none (they go off on their own)
 */
const FIREWORKS_FS = `#version 100
${HIGHP}${COMMON}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec3 u_red;
uniform vec3 u_white;
uniform vec3 u_blue;
varying vec2 v_uv;
void main() {
    vec2 p = v_uv * u_size;
    vec3 col = vec3(0.0);
    float a = 0.0;
    for (int i = 0; i < 3; i++) {
        float fi = float(i), P = 2.9 + 0.4 * fi;
        float tt = u_time + fi * 1.13, n = floor(tt / P), f = fract(tt / P);
        float seed = n * 7.31 + fi * 3.17;
        vec2 c = vec2(mix(0.2, 0.8, hash1(seed)), mix(0.25, 0.55, hash1(seed + 1.0))) * u_size;
        float pick = hash1(seed + 2.0);
        vec3 k = pick < 0.34 ? u_red : pick < 0.67 ? u_white : u_blue;
        if (f < 0.22) {
            /* the rocket going up, a short trail */
            float g = f / 0.22;
            vec2 r = vec2(c.x, mix(u_size.y + 10.0, c.y, g * (2.0 - g)));
            float d = length((p - r) * vec2(1.0, 0.35));
            float s = exp(-d * d / 6.0);
            col += vec3(1.0, 0.85, 0.6) * s; a += s;
        } else {
            float g = (f - 0.22) / 0.78, R = 130.0 + 70.0 * hash1(seed + 3.0);
            float fade = pow(1.0 - g, 1.6);
            float fl = exp(-length(p - c) / 40.0) * max(0.0, 1.0 - g * 6.0);   /* the flash */
            col += k * fl * 1.4; a += fl;
            for (int j = 0; j < 14; j++) {
                float fj = float(j), ang = fj * 0.4488 + hash1(seed + fj) * 0.3;
                vec2 sp = c + vec2(cos(ang), sin(ang)) * R * (1.0 - pow(1.0 - g, 2.2)) * (0.75 + 0.25 * hash1(seed + fj + 9.0)) + vec2(0.0, 60.0 * g * g);
                float d = length(p - sp);
                float s = exp(-d * d / 10.0) * fade * 1.3 + exp(-d / 9.0) * fade * 0.25;
                col += k * s; a += s;
            }
        }
    }
    a = clamp(a, 0.0, 1.0);
    gl_FragColor = vec4(a > 0.0 ? min(col / max(a, 0.001), vec3(1.0)) : vec3(0.0), a);
}`;

/**
 * A five-point gold star with two eyes, filling its square (Mario Night's red-line star).
 *   u_color   the star's colour (with its alpha)
 */
const STAR_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform vec4 u_color;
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
    vec2 q = v_uv * u_size - u_size * vec2(0.5, 0.53);
    float r = min(u_size.x, u_size.y) * 0.47;
    float d = star5(q * vec2(1.0, -1.0), r, 0.5);
    vec4 acc = vec4(u_color.rgb, clamp(0.5 - d, 0.0, 1.0) * u_color.a);
    vec2 e = vec2(abs(q.x) - r * 0.16, q.y + r * 0.02) / vec2(r * 0.07, r * 0.16);
    acc = over(acc, vec3(0.08, 0.06, 0.02), clamp((1.0 - length(e)) * r * 0.16, 0.0, 1.0) * acc.a);
    gl_FragColor = acc;
}`;

/**
 * A puffy cloud (Mario Night): three round bumps over a rounded base, merged smoothly, shaded darker
 * underneath and lit along the top, with a soft outline; drifting a little on the renderer's clock. Its shape
 * keeps inside its rectangle (about 2.2 times as wide as high); see-through outside it.
 *   u_seed    varies the bumps from cloud to cloud
 *   u_body (its lit top), u_shade (underneath), u_rim (the outline)
 */
const CLOUD_FS = `#version 100
${HIGHP}${COMMON}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_seed;
uniform vec3 u_body;
uniform vec3 u_shade;
uniform vec3 u_rim;
varying vec2 v_uv;
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float capsule(vec2 p, vec2 a, vec2 b, float r) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
void main() {
    float W = u_size.x, H = u_size.y;
    vec2 p = v_uv * u_size;
    /* a slow drift and bob */
    p -= vec2(sin(u_time * 0.12 + u_seed * 2.1) * W * 0.03, sin(u_time * 0.21 + u_seed * 1.3) * H * 0.02);
    float j1 = (hash1(u_seed + 1.0) - 0.5) * 0.08, j2 = (hash1(u_seed + 2.0) - 0.5) * 0.08, j3 = (hash1(u_seed + 3.0) - 0.5) * 0.06;
    float k = H * 0.07;
    float d = capsule(p, vec2(0.21 * W, 0.66 * H), vec2(0.79 * W, 0.66 * H), 0.2 * H);
    d = smin(d, length(p - vec2((0.33 + j1) * W, 0.52 * H)) - 0.22 * H, k);
    d = smin(d, length(p - vec2((0.52 + j3) * W, (0.37 + j2) * H)) - 0.29 * H, k);
    d = smin(d, length(p - vec2((0.70 - j1) * W, 0.54 * H)) - 0.2 * H, k);
    if (d > 2.0) { gl_FragColor = vec4(0.0); return; }
    /* lit at the top, shaded underneath, a little light along the upper edge */
    vec3 col = mix(u_body, u_shade, smoothstep(0.45 * H, 0.86 * H, p.y));
    col = mix(col, u_body * 1.04 + 0.04, clamp(1.0 + d / (H * 0.06), 0.0, 1.0) * (1.0 - smoothstep(0.3 * H, 0.6 * H, p.y)) * 0.6);
    /* the outline */
    col = mix(col, u_rim, clamp(1.0 - abs(d + 1.5) / 1.6, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(0.5 - d, 0.0, 1.0));
}`;

/**
 * Mario Night (layout_mario_night.js): the sky, by the time of day and the weather. A gradient (u_top to
 * u_bottom: the layout blends night, dawn, day and dusk colours by the clock), and over it, each faded in by
 * u_mood: the night's small twinkling stars, big gold power-up stars and crescent moon; the day's sun; soft
 * overcast clouds drifting; rain falling. All on the renderer's own clock (u_time); the layout sends only
 * u_mood, u_sun and the colours, when they change (a few times an hour). Drawn in panel coordinates (u_origin:
 * the layer's top-left on the panel), so a sky split round the map or the stock centre lines up. No loops.
 *   u_origin  the layer's x, y on the panel
 *   u_moon    the moon's centre x, y on the panel and radius (radius 0: no moon)
 *   u_sun     the sun's centre x, y on the panel and radius
 *   u_mood    night 0..1 (stars, moon), sun 0..1, rain 0..1, overcast 0..1
 *   u_top, u_bottom (the sky at y 0 and y 720), u_star, u_gold, u_moonc, u_sunc, u_overc (overcast clouds),
 *   u_rainc
 */
const NIGHT_FS = `#version 100
${HIGHP}${COMMON}${HASH}
uniform vec2 u_size;
uniform highp float u_time;
uniform vec2 u_origin;
uniform vec3 u_moon;
uniform vec3 u_sun;
uniform vec4 u_mood;
uniform vec3 u_top;
uniform vec3 u_bottom;
uniform vec3 u_star;
uniform vec3 u_gold;
uniform vec3 u_moonc;
uniform vec3 u_sunc;
uniform vec3 u_overc;
uniform vec3 u_rainc;
varying vec2 v_uv;
float starShape(vec2 p, float r, float rf) {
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
float vnoise(vec2 q) {
    vec2 i = floor(q), f = fract(q);
    f = f * f * (3.0 - 2.0 * f);
    float n = i.x + i.y * 57.0;
    return mix(mix(hash1(n), hash1(n + 1.0), f.x), mix(hash1(n + 57.0), hash1(n + 58.0), f.x), f.y);
}
/* a falling streak in columns cw wide, slanted: its brightness at p */
float rainLayer(vec2 p, float cw, float speed, float len, float seed) {
    float x = p.x + p.y * 0.2;
    float c = floor(x / cw), fx = x - c * cw;
    float h = hash1(c * 13.1 + seed);
    float xo = 3.0 + h * (cw - 6.0);
    float period = 210.0 + 120.0 * hash1(c * 7.7 + seed + 3.0);
    float along = mod(p.y - u_time * speed - h * 900.0, period);
    float body = clamp(1.0 - along / len, 0.0, 1.0) * step(0.0, along);
    return body * clamp(1.2 - abs(fx - xo), 0.0, 1.0);
}
void main() {
    vec2 p = v_uv * u_size + u_origin;
    float t = u_time;
    float yf = clamp(p.y / 720.0, 0.0, 1.0);
    vec3 col = mix(u_top, u_bottom, yf);
    /* the sun: a glow and a disc */
    if (u_mood.y > 0.0) {
        float ds = length(p - u_sun.xy) - u_sun.z;
        col += u_sunc * exp(-max(ds, 0.0) / (u_sun.z * 1.4)) * 0.45 * u_mood.y;
        col = mix(col, mix(u_sunc, vec3(1.0, 1.0, 0.92), 0.35), clamp(0.5 - ds, 0.0, 1.0) * u_mood.y);
    }
    if (u_mood.x > 0.0) {
        /* the small stars: one in some 48 px cells, kept off the cell's edges, fewer low down */
        vec2 cs = vec2(48.0);
        vec2 c = floor(p / cs), f = p - c * cs;
        float n = c.x * 57.0 + c.y * 131.0;
        if (hash1(n) < 0.42 - 0.25 * yf) {
            vec2 sp = vec2(8.0) + vec2(hash1(n + 1.0), hash1(n + 2.0)) * (cs - 16.0);
            float r = 0.9 + 1.4 * hash1(n + 3.0);
            /* the twinkle: each star its own speed and phase, from nearly out to full; one in four blinks hard */
            float s = 0.5 + 0.5 * sin(t * (1.5 + 3.0 * hash1(n + 4.0)) + hash1(n + 5.0) * 6.283);
            float tw = hash1(n + 7.0) < 0.25 ? 0.03 + 0.97 * s * s * s : 0.15 + 0.85 * s;
            r *= 0.75 + 0.35 * s;   /* and a little bigger as it brightens */
            float d = length(f - sp);
            float core = clamp(r - d + 0.5, 0.0, 1.0);
            float halo = exp(-d * d / (r * r * 6.0)) * 0.35;
            vec2 q = abs(f - sp);
            float ray = hash1(n + 6.0) > 0.7 ? exp(-q.y * 1.6) * exp(-q.x / (r * 3.5)) + exp(-q.x * 1.6) * exp(-q.y / (r * 3.5)) : 0.0;
            col = mix(col, u_star, clamp(core + halo + ray * 0.6, 0.0, 1.0) * tw * u_mood.x);
        }
        /* the big gold stars: only in the top band (clear of the readings), none by the moon */
        vec2 bs = vec2(200.0, 150.0);
        vec2 bc = floor(p / bs), bf = p - bc * bs;
        float m = bc.x * 31.0 + 400.0;
        vec2 sp = vec2(40.0, 30.0) + vec2(hash1(m + 1.0), hash1(m + 2.0)) * (bs - vec2(80.0, 70.0));
        if (bc.y < 0.5 && hash1(m) < 0.5 && (u_moon.z <= 0.0 || length(bc * bs + sp - u_moon.xy) > u_moon.z + 70.0)) {
            float pulse = 0.5 + 0.5 * sin(t * 1.5 + hash1(m + 3.0) * 6.283);
            float r = 11.0 + 5.0 * hash1(m + 4.0) + 2.0 * pulse;
            float a = 0.25 * sin(t * 0.7 + hash1(m + 5.0) * 6.283);
            vec2 q = bf - sp;
            q = vec2(cos(a) * q.x - sin(a) * q.y, sin(a) * q.x + cos(a) * q.y);
            float d = starShape(q * vec2(1.0, -1.0), r, 0.5);
            col += u_gold * exp(-max(d, 0.0) / 9.0) * (0.25 + 0.3 * pulse) * u_mood.x;
            col = mix(col, u_gold, clamp(0.5 - d, 0.0, 1.0) * u_mood.x);
            vec2 e = vec2(abs(q.x) - r * 0.16, q.y + r * 0.02) / vec2(r * 0.07, r * 0.16);
            col = mix(col, vec3(0.08, 0.06, 0.02), clamp((1.0 - length(e)) * r * 0.16, 0.0, 1.0) * clamp(0.5 - d, 0.0, 1.0) * u_mood.x);
        }
        /* the crescent moon, with a soft glow */
        if (u_moon.z > 0.0) {
            float dm = length(p - u_moon.xy) - u_moon.z;
            float dc = length(p - u_moon.xy - vec2(u_moon.z * 0.42, -u_moon.z * 0.18)) - u_moon.z * 0.86;
            float cres = max(dm, -dc);
            col += u_moonc * exp(-max(dm, 0.0) / (u_moon.z * 0.6)) * 0.18 * u_mood.x;
            col = mix(col, u_moonc, clamp(0.5 - cres, 0.0, 1.0) * u_mood.x);
        }
    }
    /* falling stars: three slots, each now and then (about one in two of its turns) a streak across the
     * upper sky, down and to one side, its head bright and its tail fading, gone within a second and a half */
    if (u_mood.x > 0.0) {
        for (int i = 0; i < 3; i++) {
            float fi = float(i), P = 5.0 + 2.3 * fi;
            float tt = t + fi * 3.1, k = floor(tt / P), f = fract(tt / P) * P;   /* seconds into this turn */
            float sd = k * 17.3 + fi * 101.0;
            if (hash1(sd) > 0.55 || f > 1.4) continue;
            float g = f / 1.4;                                                   /* 0..1 along its fall */
            float side = hash1(sd + 1.0) < 0.5 ? -1.0 : 1.0;
            vec2 dir = normalize(vec2(side * (0.75 + 0.5 * hash1(sd + 2.0)), 0.45 + 0.25 * hash1(sd + 3.0)));
            vec2 start = vec2(200.0 + 1520.0 * hash1(sd + 4.0), 30.0 + 140.0 * hash1(sd + 5.0));
            vec2 head = start + dir * (480.0 * g);
            vec2 d = p - head;
            float along = -dot(d, dir), across = abs(d.x * dir.y - d.y * dir.x);
            float len = 150.0 * min(1.0, g * 3.0);
            float fade = sin(3.14159 * g);                                       /* in, then out */
            float tail = step(0.0, along) * clamp(1.0 - along / max(len, 1.0), 0.0, 1.0) * clamp(2.4 - across * (0.8 + along / 150.0), 0.0, 1.0);   /* thicker at the head */
            float glow = exp(-dot(d, d) / 30.0);
            col = mix(col, u_star, clamp(tail * 0.9 + glow, 0.0, 1.0) * fade * u_mood.x);
        }
    }
    /* overcast: soft cloud banks drifting slowly, thicker at the top */
    if (u_mood.w > 0.0) {
        vec2 q = p / vec2(300.0, 120.0) + vec2(t * 0.012, 0.0);
        float nz = vnoise(q) * 0.65 + vnoise(q * 2.3 + 7.0) * 0.35;
        float cover = smoothstep(0.35, 0.7, nz) * (1.0 - 0.55 * yf);
        col = mix(col, u_overc * (0.85 + 0.3 * nz), cover * u_mood.w);
    }
    /* rain: two layers of slanted streaks, the near ones longer and faster */
    if (u_mood.z > 0.0) {
        float r = rainLayer(p, 23.0, 900.0, 42.0, 1.0) * 0.55 + rainLayer(p, 13.0, 620.0, 24.0, 5.0) * 0.32;
        col = mix(col, u_rainc, clamp(r, 0.0, 1.0) * u_mood.z);
    }
    gl_FragColor = vec4(col, 1.0);
}`;

/**
 * The star buddy (Mario Night): an original round-pointed star character, sat behind the right edge of the
 * KOMBI's dark gear box so the box hides part of it and it peeks out from behind. Its face follows the drive
 * mode, and it bobs, blinks and breathes on the renderer's clock. See-through outside it.
 *   u_face   0 happy (comfort), 1 fired up (sport: brows down, smirk, a flickering aura), 2 sleepy (eco: eyes
 *            closed, a slow bob, a drifting z), 3 startled (reverse: round eyes, an O mouth, a shiver)
 *   u_body, u_shade (its lit and shaded sides), u_line (outline, eyes, mouth), u_cheek, u_aura
 */
const BUDDY_FS = `#version 100
${HIGHP}${COMMON}
uniform vec2 u_size;
uniform highp float u_time;
uniform float u_face;
uniform vec3 u_body;
uniform vec3 u_shade;
uniform vec3 u_line;
uniform vec3 u_cheek;
uniform vec3 u_aura;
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
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float ink(float d) { return clamp(0.5 - d, 0.0, 1.0); }
void main() {
    float t = u_time;
    float happy = step(u_face, 0.5), fired = step(0.5, u_face) * step(u_face, 1.5);
    float sleepy = step(1.5, u_face) * step(u_face, 2.5), startled = step(2.5, u_face);
    float r = min(u_size.x, u_size.y) * 0.34;
    /* y up, from the middle; bob, lean and breathe by mood */
    float bob = happy * 5.0 * sin(t * 2.2) + fired * 2.5 * sin(t * 9.0) + sleepy * 6.0 * sin(t * 0.9) + startled * 2.0 * sin(t * 31.0);
    float lean = 0.12 + happy * 0.06 * sin(t * 1.1) + sleepy * (0.10 + 0.04 * sin(t * 0.9)) - fired * 0.05;
    float breathe = 1.0 + 0.025 * sin(t * (sleepy > 0.5 ? 0.9 : 2.0));
    vec2 p0 = (v_uv * u_size - u_size * 0.5) * vec2(1.0, -1.0) - vec2(0.0, bob);
    float cs = cos(lean), sn = sin(lean);
    vec2 p = vec2(cs * p0.x + sn * p0.y, -sn * p0.x + cs * p0.y) / breathe;
    float d = star5(p, r * 0.9, 0.55) - r * 0.10;
    vec4 acc = vec4(0.0);
    /* an aura round it: fired up, a flickering flame; otherwise a faint glow */
    float flick = 0.6 + 0.4 * sin(t * 14.0 + atan(p.y, p.x) * 5.0) * sin(t * 9.0 + atan(p.y, p.x) * 3.0);
    float aura = exp(-max(d, 0.0) / (r * (0.10 + 0.08 * fired * flick))) * (0.25 + 0.6 * fired * flick);
    acc = over(acc, u_aura, aura * step(0.0, d));
    /* the body: shaded underneath and to the right, a soft highlight top left, a dark outline */
    vec3 col = mix(u_shade, u_body, smoothstep(-r * 0.9, r * 0.5, p.y - p.x * 0.35));
    vec2 hl = p - vec2(-0.32 * r, 0.38 * r);
    col = mix(col, vec3(1.0), 0.45 * exp(-dot(hl, hl) / (0.035 * r * r)));
    float lw = r * 0.055;
    col = mix(col, u_line, clamp(d + lw + 0.5, 0.0, 1.0));
    acc = over(acc, col, ink(d));
    float inside = ink(d + lw);
    /* the face, a little to the right (the side out from behind the box), looking left */
    vec2 fc = vec2(0.25 * r, 0.02 * r);
    vec2 q = p - fc;
    float side = q.x < 0.0 ? -1.0 : 1.0;
    vec2 e = vec2(side * 0.17 * r - 0.03 * r, 0.10 * r);        /* this side's eye */
    vec2 qe = q - e;
    /* cheeks: happy and sleepy */
    vec2 qc = (q - vec2(side * 0.33 * r, -0.10 * r)) / vec2(0.10 * r, 0.055 * r);
    acc = over(acc, u_cheek, clamp((1.0 - length(qc)) * 6.0, 0.0, 1.0) * 0.55 * (happy + sleepy) * inside);
    /* eyes */
    float blink = happy * step(fract(t / 3.7), 0.035) + fired * step(fract(t / 5.3), 0.03);
    vec2 er = vec2(0.075 * r, 0.15 * r * mix(1.0, 0.12, blink)) * (1.0 + 0.3 * startled);
    float eye = clamp((1.0 - length(qe / er)) * er.x * 0.9, 0.0, 1.0) * (1.0 - sleepy);
    /* fired up: a brow slanting down to the middle cuts the top of each eye */
    vec2 b0 = e + vec2(side * 0.11 * r, 0.20 * r), b1 = e + vec2(-side * 0.10 * r, 0.06 * r);
    float browY = b0.y + (q.x - b0.x) * (b1.y - b0.y) / (b1.x - b0.x);    /* the brow line's height here */
    float under = clamp(browY - 0.03 * r - q.y + 0.5, 0.0, 1.0);
    eye *= mix(1.0, under, fired);
    acc = over(acc, u_line, eye * inside);
    acc = over(acc, u_line, ink(seg(q, b0, b1) - 0.035 * r) * fired * inside);
    /* startled: raised brows */
    acc = over(acc, u_line, ink(seg(q, e + vec2(-0.08 * r, 0.27 * r), e + vec2(0.08 * r, 0.30 * r)) - 0.02 * r) * startled * inside);
    /* a shine in each open eye */
    vec2 sh = qe - vec2(-0.025 * r, 0.06 * r) * (1.0 + 0.3 * startled);
    acc = over(acc, vec3(1.0), ink(length(sh) - 0.032 * r * (1.0 + 0.4 * startled)) * eye);
    /* sleepy: closed eyes, arcs smiling down */
    float arc = abs(length(qe - vec2(0.0, 0.07 * r)) - 0.09 * r) - 0.022 * r;
    acc = over(acc, u_line, ink(arc) * step(qe.y, 0.05 * r) * sleepy * inside);
    /* mouths */
    vec2 m = q - vec2(-0.03 * r, -0.20 * r);
    float open = max(length(m - vec2(0.0, 0.06 * r)) - 0.13 * r, m.y - 0.03 * r);                 /* happy: open smile */
    acc = over(acc, u_line, ink(open) * happy * inside);
    vec2 tg = m - vec2(0.0, -0.05 * r);
    acc = over(acc, u_cheek * 0.8, ink(length(tg / vec2(1.0, 0.6)) - 0.055 * r) * ink(open + 0.012 * r) * happy * inside);
    acc = over(acc, u_line, ink(seg(m, vec2(-0.11 * r, 0.02 * r), vec2(0.09 * r, -0.03 * r)) - 0.03 * r) * fired * inside);   /* a smirk */
    float calm = abs(length(m - vec2(0.0, 0.08 * r)) - 0.10 * r) - 0.018 * r;                    /* sleepy: a small smile */
    acc = over(acc, u_line, ink(calm) * step(m.y, 0.0) * step(abs(m.x), 0.08 * r) * sleepy * inside);
    acc = over(acc, u_line, ink(length(m / vec2(0.8, 1.1)) - 0.06 * r) * startled * inside);      /* O */
    /* sleepy: a z drifting up and fading, top right */
    float zf = fract(t / 2.6);
    vec2 z = (p0 - vec2(0.80 * r, 0.62 * r + zf * 0.35 * r)) / (0.13 * r * (0.7 + 0.5 * zf));
    float zd = min(min(seg(z, vec2(-0.5, 0.5), vec2(0.5, 0.5)), seg(z, vec2(0.5, 0.5), vec2(-0.5, -0.5))), seg(z, vec2(-0.5, -0.5), vec2(0.5, -0.5)));
    acc = over(acc, u_body, clamp((0.16 - zd) * 0.13 * r, 0.0, 1.0) * sleepy * sin(3.14159 * zf));
    gl_FragColor = acc;
}`;

module.exports = { HIGHP, COMMON, GLYPH, FLAT_FS, PANEL_FS, DIAL_FS, BAND_FS, TEXT_FS, BG_FS, ICON_FS, SPARK_FS, CAR_FS, LEDS_FS, FLAG_FS, EAGLE_FS, FIREWORKS_FS, NIGHT_FS, STAR_FS, CLOUD_FS, BUDDY_FS };
