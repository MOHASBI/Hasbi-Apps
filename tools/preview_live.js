'use strict';
/**
 * preview_live.js - writes an HTML page that draws a layout as the cluster would (the same scene and GLSL
 * shaders as preview.js) and keeps drawing it on a running clock, so the animated pieces (u_time: the night
 * sky's stars, the flag, the shift lights' flash) move. The readings are fixed at the values given. Open the
 * page in a browser; nothing else is needed.
 *
 *   node tools/preview_live.js [--layout mario_night] [--look comfort|sport|efficient] [--centre info|map|stock]
 *                              [--kmh] [--speed 62] [--rpm 3200] [--gear 4] [--out preview_live.html]
 *
 * With a layout whose sky follows the time and the weather (Mario Night), the page has controls: the hour
 * (a slider, and a time-lapse through the day), rain, and the light sensor saying dark. The scene is built for
 * every half hour with and without each, and only what differs from the first is kept in the page.
 */
const fs = require('fs');
const path = require('path');
const { makeScene } = require('./scene');
const { page } = require('./preview');
const hm = (h) => (h == null ? '--' : Math.floor(h) + ':' + ('0' + Math.round((h % 1) * 60)).slice(-2));

const a = { layout: 'mario_night', look: 'comfort', centre: 'info', kmh: false, speed: 62, rpm: 3200, gear: 4, out: 'preview_live.html' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (k === 'kmh') a.kmh = true;
    else a[k] = isNaN(Number(argv[i + 1])) ? argv[++i] : Number(argv[++i]);
}

function build(sky) {
    const s = makeScene({ layout: a.layout, look: a.look, options: { centre: a.centre, speedUnit: a.kmh ? 'kmh' : 'mph', vehicle: 'phev', cluster: 'standard' },
        data: Object.assign({ speed: a.speed * (a.kmh ? 1 : 1.609344), rpm: a.rpm, gear: a.gear, stage: 'D', oil: 96, coolant: 90, outside: 9, soc: 64, kw: -12.4, erange: 29,
            frange: 520, fuel: 55, gearbox: 78, iat: 31, battTemp: 27, boostActual: 0.82, splitRear: 62, engineOn: a.rpm > 300, fuelPct: 55 }, sky || {}) });
    for (let i = 0; i < 60; i++) s.engine._tick();
    const sc = s.scene();
    s.stop();
    return sc;
}
const layoutMod = require('../apps/cluster_layouts/layouts').byId(a.layout);
const hasSky = typeof layoutMod.sky === 'function';
const HOURS = [];
for (let h = 0; h < 24; h += 0.5) HOURS.push(h);
/* the variants: [hour][rain][dark] -> { quad index: { uniform: value } } that differ from the first */
const scene = build(hasSky ? { skyHour: 12 } : null);
const variants = [];
let sunrise = null, sunset = null;
if (hasSky) {
    const st = layoutMod.sky(layoutMod.palette(a.look), { skyHour: 12 });
    sunrise = st.sunrise; sunset = st.sunset;
    // rain and the light sensor only when the layout's weather is on
    const W = layoutMod.weather !== false;
    HOURS.forEach((h, hi) => [0, 1].forEach((rain) => [false, true].forEach((dark) => {
        if (!W && (rain || dark)) { variants[(hi * 2 + rain) * 2 + (dark ? 1 : 0)] = {}; return; }
        const v = build({ skyHour: h, rain, lightNight: dark ? true : undefined });
        if (v.quads.length !== scene.quads.length) throw new Error('the layout changed its pieces with the sky');
        const diff = {};
        v.quads.forEach((q, i) => Object.keys(q.uniforms).forEach((n) => {
            if (/^u_(text|x)$/.test(n)) return;   // texts (the clock) as built first
            if (JSON.stringify(q.uniforms[n]) !== JSON.stringify(scene.quads[i].uniforms[n])) (diff[i] = diff[i] || {})[n] = q.uniforms[n];
        }));
        variants[(hi * 2 + rain) * 2 + (dark ? 1 : 0)] = diff;
    })));
}

/* preview.js's page draws once; here each layer's program is built once and the whole scene redrawn every frame */
let html = page(scene, a.centre === 'map', []);
const start = html.indexOf('gl.viewport(');
const end = html.indexOf('window.__errors');
const loop = `const VARIANTS = ${JSON.stringify(variants)}, HOURS = ${JSON.stringify(HOURS)};
const BASEU = S.quads.map((q) => Object.assign({}, q.uniforms));
let shown = -1;
function applySky() {
  if (!VARIANTS.length) return;
  const h = Number(document.getElementById('hour').value), rain = document.getElementById('rain').checked ? 1 : 0, dark = document.getElementById('dark').checked ? 1 : 0;
  const k = (h * 2 + rain) * 2 + dark;
  const hh = Math.floor(HOURS[h]), mm = HOURS[h] % 1 ? '30' : '00';
  document.getElementById('hourLbl').textContent = hh + ':' + mm;
  if (k === shown) return;
  shown = k;
  S.quads.forEach((q, i) => { q.uniforms = Object.assign({}, BASEU[i], VARIANTS[k][i] || {}); });
}
const progs = S.quads.map((q) => {
  const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, q.fs));
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { errors.push('link: ' + gl.getProgramInfoLog(p)); return null; }
  return p;
});
let lapse = false, lapseAt = 0;
function frame(ms) {
  const time = ms / 1000;
  if (VARIANTS.length) {
    const el = document.getElementById('hour');
    if (lapse && ms - lapseAt > 250) { lapseAt = ms; el.value = (Number(el.value) + 1) % HOURS.length; }
    applySky();
  }
  gl.viewport(0, 0, S.w, S.h); gl.clearColor(0, 0, 0, MAPW ? 0 : 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  S.quads.forEach((q, i) => {
    const p = progs[i]; if (!p) return;
    gl.useProgram(p);
    const loc = gl.getAttribLocation(p, 'a_position'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const m = new Float32Array([2*q.w/S.w,0,0,0, 0,2*q.h/S.h,0,0, 0,0,1,0, 2*q.x/S.w-1, 1-2*(q.y+q.h)/S.h, 0,1]);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, 'u_mvp'), false, m);
    for (const n in q.uniforms) {
      const u = q.uniforms[n], v = u.v, t = u.type;
      const l = gl.getUniformLocation(p, t ? n + '[0]' : n) || gl.getUniformLocation(p, n);
      if (!l) continue;
      const w = t === 'vec4' ? 4 : t === 'vec3' ? 3 : t === 'vec2' ? 2 : v.length;
      if (w === 1) gl.uniform1fv(l, v); else if (w === 2) gl.uniform2fv(l, v); else if (w === 3) gl.uniform3fv(l, v); else gl.uniform4fv(l, v);
    }
    const lt = gl.getUniformLocation(p, 'u_time'); if (lt) gl.uniform1f(lt, time);
    let unit = 0;
    for (const s in q.binds) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex[q.binds[s]]); gl.uniform1i(gl.getUniformLocation(p, s), unit); unit++; }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  });
  requestAnimationFrame(frame);
}
if (errors.length) console.error(errors.join('\\n'));
requestAnimationFrame(frame);
`;
if (start < 0 || end < 0) throw new Error('preview.js page() changed: cannot find its draw loop');
html = html.slice(0, start) + loop + html.slice(end);
/* fit the 1920 x 720 panel to the window */
const controls = !hasSky ? '' : `<div id="ctl" style="position:fixed;left:0;right:0;bottom:0;padding:10px 16px;background:#111c;color:#eee;font:14px system-ui,sans-serif;display:flex;gap:18px;align-items:center;flex-wrap:wrap">
<label>Time <input id="hour" type="range" min="0" max="${HOURS.length - 1}" value="${HOURS.indexOf(12)}" style="width:320px;vertical-align:middle"> <b id="hourLbl">12:00</b></label>
<button id="lapse">Play time-lapse</button>
<label style="${layoutMod.weather === false ? 'display:none' : ''}"><input id="rain" type="checkbox"> Rain</label>
<label style="${layoutMod.weather === false ? 'display:none' : ''}"><input id="dark" type="checkbox"> Light sensor says dark</label>
<span style="opacity:.7">sunrise ${hm(sunrise)} · sunset ${hm(sunset)} today (latitude 51.5°)</span></div>`;
html = html.replace('<body style="margin:0;background:#000;position:relative">',
    '<body style="margin:0;background:#000">' + controls + '<div id="fit" style="position:relative;width:1920px;height:720px;transform-origin:0 0">')
    .replace('</script></body>', `function fit() { document.getElementById('fit').style.transform = 'scale(' + Math.min(innerWidth / 1920, (innerHeight - ${hasSky ? 56 : 0}) / 720) + ')'; }
addEventListener('resize', fit); fit();
const lb = document.getElementById('lapse');
if (lb) lb.onclick = () => { lapse = !lapse; lb.textContent = lapse ? 'Stop time-lapse' : 'Play time-lapse'; };
</script></div></body>`);
html = html.replace('<!doctype html><html>', '<!doctype html><html><head><meta charset="utf-8"><title>' + a.layout + ' preview</title></head>');
fs.writeFileSync(a.out, html);
console.log('wrote ' + path.resolve(a.out));
process.exit(0);
