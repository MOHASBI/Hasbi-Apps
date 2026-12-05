'use strict';
/**
 * lyrics.js - Settings > Lyrics: the song the car is playing (CarPlay, Bluetooth), its synced lyrics from LRCLIB
 * (https://lrclib.net: free, no key, an open database of time-coded lyrics), and the line being sung now, for
 * the themes to show on the cluster (layouts.js adds two lines when the setting is on).
 *
 * How it works, as G's Music and Car Lyrics do it (Car Lyrics: arefahmad/idrive7-apps, MIT License,
 * Copyright (c) 2026 Aref; its now-playing fields and its uplink resolver are adapted here):
 *   - the car's own media player tells apps what it plays, to show it in its own media screens: BMW's
 *     MediaPlayer interface, one instance per source (CarPlayMedia, ExternalDeviceBtA / B), fields
 *     currentItemMetadata (title, artist, album), currentItemTime ({ elapsed, total } ms, about once a second)
 *     and playerState (PLAYER_STATE_PLAY / _PAUSE / _STOP). Read only: nothing is ever sent to the car.
 *   - a clock runs on between the car's times (at most HOLD_MS past the last), so the lines change on time.
 *   - the lyrics come over the MGU Store's internet uplink (app.json "internet"): the head unit's own resolver
 *     can't reach the internet, so host names go through the uplink lease's DNS servers.
 *
 *   const L = require('./lyrics'); L.start(ctx.signals, ctx.dataDir, log); L.stop();
 *   L.lines()   // { now: 'the line', next: 'the line after', title, artist, state } for the cluster
 *
 * Node 8: no ?., ??, object spread or optional catch binding.
 */
const dns = require('dns');
const fs = require('fs');
const https = require('https');
const path = require('path');
const querystring = require('querystring');

const MP = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
const INSTANCES = ['CarPlayMedia', 'ExternalDeviceBtA', 'ExternalDeviceBtB'];
const FIELDS = ['currentItemMetadata', 'currentItemTime', 'playerState'];
const HOST = 'lrclib.net';
const UA = 'cluster-layouts (iDrive 7 instrument cluster app)';
const HOLD_MS = 4000;          // the clock runs at most this far past the car's last time
const LEAD_MS = 250;           // a line shows this much before its time stamp
const RETRY_MS = 30000;        // a failed lookup (offline) tried again after this
const CACHE = 30;              // songs kept
const TIMEOUT_MS = 10000;
const MAX_BODY = 1024 * 1024;

/* ---------- the car's media player ---------- */

/** A value out of its typed wrapper ({ stringValue: 'x' }), else as it is. */
function unwrap(v) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
        const k = Object.keys(v).filter((x) => /value$/i.test(x) && v[x] !== null && v[x] !== undefined && v[x] !== '')[0];
        if (k !== undefined && typeof v[k] !== 'object') return v[k];
    }
    return v;
}
/** { title, artist, album } from currentItemMetadata ([{ key: 'TITLE', value: { stringValue } }, ...] or an object), or null. */
function metaOf(v) {
    const o = {};
    if (Array.isArray(v)) {
        v.forEach((e) => {
            if (!e || typeof e !== 'object') return;
            const k = e.key || e.type || e.name || e.attribute;
            const val = unwrap(e.value !== undefined ? e.value : e.text !== undefined ? e.text : e.data);
            if (typeof k === 'string' && (typeof val === 'string' || typeof val === 'number') && o[k.toLowerCase()] === undefined) o[k.toLowerCase()] = String(val);
        });
    } else if (v && typeof v === 'object') Object.keys(v).forEach((k) => { const x = unwrap(v[k]); if (typeof x === 'string') o[k.toLowerCase()] = x; });
    else return null;
    const get = (re) => { const k = Object.keys(o).filter((x) => re.test(x))[0]; return k ? String(o[k]).replace(/\s+/g, ' ').trim() : ''; };
    const title = get(/^(title|track_?title|song_?title)$/);
    return title ? { title, artist: get(/^artist$/), album: get(/^album$/) } : null;
}

/** Each source's latest values: inst -> { meta, time, timeAt, state, at }. */
const players = new Map();
let subs = [];

function put(inst, field, v) {
    if (!players.has(inst)) players.set(inst, {});
    const p = players.get(inst), now = Date.now();
    if (field === 'currentItemMetadata') { p.meta = metaOf(v); p.at = now; }
    else if (field === 'currentItemTime') {
        const t = v && typeof v === 'object' ? v : null;
        let el = t ? Number(unwrap(t.elapsed)) : NaN, tot = t ? Number(unwrap(t.total)) : NaN;
        if (tot > 0 && tot < 36000 && el < 36000) { el *= 1000; tot *= 1000; }   // seconds (an older unit)
        if (el >= 0) { p.elapsed = el; p.total = tot > 0 ? tot : null; p.timeAt = now; p.at = now; }
    } else if (field === 'playerState') { p.state = String(unwrap(v)); p.at = now; }
}

/** The song playing (CarPlay first), with where it is now: { key, title, artist, album, total, position, playing } or null. */
function track() {
    let best = null;
    players.forEach((p, inst) => {
        if (!p.meta) return;
        const playing = /PLAY$/.test(p.state || '') || (!p.state && p.timeAt && Date.now() - p.timeAt < 3000);
        const score = (playing ? 10 : 0) + (inst === 'CarPlayMedia' ? 1 : 0);
        if (best && (score < best.score || (score === best.score && p.at <= best.at))) return;
        let position = null;
        if (p.elapsed >= 0) position = p.elapsed + (playing ? Math.min(Date.now() - p.timeAt, HOLD_MS) : 0);
        best = { key: p.meta.title + '|' + p.meta.artist, title: p.meta.title, artist: p.meta.artist, album: p.meta.album,
            total: p.total || null, position, playing, score, at: p.at };
    });
    return best;
}

/* ---------- the internet, through the Store's uplink ---------- */

/** The uplink lease ({ ip, dns: [...] }), or null while offline. */
function lease(dataDir) {
    const files = [path.join(dataDir || '.', 'uplink.json'), '/run/mgu-uplink/lease.json'];
    for (let i = 0; i < files.length; i++) {
        try { const l = JSON.parse(fs.readFileSync(files[i], 'utf8')); if (l && l.ip) return l; } catch (e) { /* next */ }
    }
    return null;
}
let resolverKey = '', resolver = null;
const dnsCache = new Map();
/** The `lookup` of a request: through the lease's DNS servers, or undefined (the system resolver, a PC). */
function lookupFor(l) {
    const servers = l && Array.isArray(l.dns) ? l.dns.filter((s) => typeof s === 'string' && s) : [];
    if (!servers.length) return undefined;
    const k = servers.join(',');
    if (k !== resolverKey) { resolver = new dns.Resolver(); resolver.setServers(servers); resolverKey = k; dnsCache.clear(); }
    const r = resolver;
    return (hostname, options, cb) => {
        if (typeof options === 'function') cb = options;
        const hit = dnsCache.get(hostname);
        if (hit && hit.until > Date.now()) { setImmediate(() => cb(null, hit.addr, 4)); return; }
        r.resolve4(hostname, (err, addrs) => {
            if (err || !addrs || !addrs.length) { cb(err || new Error('no address for ' + hostname)); return; }
            dnsCache.set(hostname, { addr: addrs[0], until: Date.now() + 300000 });
            cb(null, addrs[0], 4);
        });
    };
}
/** GET https://lrclib.net<pathname> -> { status, json } (json null when not JSON). */
function get(dataDir, pathname) {
    return new Promise((resolve, reject) => {
        const opts = { method: 'GET', host: HOST, port: 443, path: pathname, headers: { 'User-Agent': UA, Accept: 'application/json' }, timeout: TIMEOUT_MS };
        const lookup = lookupFor(lease(dataDir));
        if (lookup) opts.lookup = lookup;
        const req = https.request(opts, (res) => {
            const chunks = [];
            let n = 0;
            res.on('data', (c) => { n += c.length; if (n > MAX_BODY) { req.abort(); reject(new Error('too large')); } else chunks.push(c); });
            res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { /* not JSON */ } resolve({ status: res.statusCode, json }); });
            res.on('error', reject);
        });
        req.on('timeout', () => { req.abort(); reject(new Error('timed out')); });
        req.on('error', reject);
        req.end();
    });
}

/* ---------- the lyrics ---------- */

/** The glyph atlas has ASCII letters, digits and a few signs: quotes straightened, accents dropped, the rest left out. */
const ATLAS = "0123456789-°PRNDSMOILCATEHKXFUGBVYWQJZ/ .:%+,'!|()abcdefghijklmnopqrstuvwxyz~<>=#&*?_";
const FOLD = { '‘': "'", '’': "'", '`': "'", '´': "'", '"': "'", '“': "'", '”': "'", 'ß': 'ss',
    'æ': 'ae', 'œ': 'oe', 'ø': 'o', '–': '-', '—': '-', '…': '...', ';': ',', ' ': ' ' };
function clean(s) {
    let t = String(s || '');
    try { t = t.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* no ICU: as it is */ }
    t = t.split('').map((c) => (FOLD[c] !== undefined ? FOLD[c] : c)).join('');
    t = t.replace(/\[|\{/g, '(').replace(/\]|\}/g, ')');
    t = t.split('').filter((c) => ATLAS.indexOf(c) >= 0 || ATLAS.indexOf(c.toUpperCase()) >= 0).join('');
    return t.replace(/\s+/g, ' ').trim();
}
/** LRC text -> [{ t: ms, text }] sorted ([mm:ss.xx] stamps, several a line allowed; [offset:ms]). */
function parseLrc(lrc) {
    const out = [];
    let offset = 0;
    String(lrc || '').split(/\r?\n/).forEach((raw) => {
        const off = /^\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
        if (off) { offset = Number(off[1]) || 0; return; }
        const stamps = [];
        let rest = raw, m;
        const re = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
        while ((m = re.exec(rest))) {
            stamps.push(Number(m[1]) * 60000 + Number(m[2]) * 1000 + (m[3] ? Number((m[3] + '00').slice(0, 3)) : 0));
            rest = rest.slice(m[0].length);
        }
        const text = clean(rest);
        stamps.forEach((t) => out.push({ t, text }));
    });
    out.forEach((l) => { l.t = Math.max(0, l.t - offset); });
    out.sort((a, b) => a.t - b.t);
    return out;
}

/** key -> { state: 'loading' | 'synced' | 'none' | 'error', lines, at } */
const cache = new Map();
let DATA = null, LOG = null;

function lookup(tr) {
    const c = { state: 'loading', lines: [], at: Date.now() };
    cache.set(tr.key, c);
    while (cache.size > CACHE) cache.delete(cache.keys().next().value);
    const q = { track_name: tr.title, artist_name: tr.artist };
    if (tr.album) q.album_name = tr.album;
    if (tr.total) q.duration = Math.round(tr.total / 1000);
    const synced = (j) => j && typeof j.syncedLyrics === 'string' && j.syncedLyrics.length > 0;
    get(DATA, '/api/get?' + querystring.stringify(q))
        .then((r) => (synced(r.json) ? r.json : get(DATA, '/api/search?' + querystring.stringify({ track_name: tr.title, artist_name: tr.artist }))
            .then((s) => (Array.isArray(s.json) ? s.json.filter(synced)[0] || null : null))))
        .then((j) => {
            if (j && synced(j)) { c.lines = parseLrc(j.syncedLyrics); c.state = c.lines.length ? 'synced' : 'none'; }
            else c.state = 'none';
            if (LOG) LOG.info('lyrics: ' + tr.title + ' / ' + tr.artist + ': ' + c.state + (c.lines.length ? ' (' + c.lines.length + ' lines)' : ''));
        })
        .catch((e) => { c.state = 'error'; c.at = Date.now(); if (LOG) LOG.warn('lyrics: ' + e.message); });
}

/** What the cluster shows now: { now, next, title, artist, state }; empty while nothing plays. */
function lines() {
    const tr = track();
    if (!tr) return { now: '', next: '', title: '', artist: '', state: 'idle' };
    let c = cache.get(tr.key);
    if (!c || (c.state === 'error' && Date.now() - c.at > RETRY_MS)) { lookup(tr); c = cache.get(tr.key); }
    const base = { title: clean(tr.title), artist: clean(tr.artist), state: c.state, now: '', next: '' };
    if (c.state !== 'synced' || tr.position === null) return base;
    const at = tr.position + LEAD_MS;
    let i = -1;
    for (let k = 0; k < c.lines.length && c.lines[k].t <= at; k++) i = k;
    base.now = i >= 0 ? c.lines[i].text || '...' : '...';
    base.next = i + 1 < c.lines.length ? c.lines[i + 1].text : '';
    return base;
}

/** Subscribe to the car's media player (read only), once: turning the setting off only hides the lines. */
let started = false;
function start(signals, dataDir, log) {
    if (started) return;
    started = true;
    DATA = dataDir; LOG = log;
    if (!signals || !signals.watch) return;
    INSTANCES.forEach((inst) => {
        const h = {};
        FIELDS.forEach((f) => { h[f] = (v) => put(inst, f, v); });
        Promise.resolve(signals.watch(MP, inst, h, log, { pollMs: 15000 }))
            .then((s) => { if (s) subs.push(s); })
            .catch((e) => { if (log) log.warn('lyrics: ' + inst + ': ' + e.message); });
    });
}
function stop() {
    subs.forEach((s) => { try { if (s.shutdown) s.shutdown(); } catch (e) { /* gone */ } });
    subs = [];
    players.clear();
}

module.exports = { start, stop, lines, track, parseLrc, clean, metaOf, _put: put, _cache: cache };
