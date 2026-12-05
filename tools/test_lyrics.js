'use strict';
/**
 * test_lyrics.js - Settings > Lyrics (apps/cluster_layouts/lyrics.js): LRC parsing, text folded to the glyph atlas,
 * the car's metadata read, the line sung now (with the clock running between the car's times), and the two lines a
 * theme gets.
 *   node tools/test_lyrics.js
 */
const assert = require('assert');
const LY = require('../apps/cluster_layouts/lyrics');
let ok = 0;
const check = (name, fn) => { fn(); ok++; console.log('ok   ' + name); };

check('LRC: stamps, several a line, offset, sorted', () => {
    const l = LY.parseLrc('[offset:+500]\n[00:02.00][00:10.50]Hello\n[00:05]World\nno stamp');
    assert.deepStrictEqual(l.map((x) => [x.t, x.text]), [[1500, 'Hello'], [4500, 'World'], [10000, 'Hello']]);
});
check('text folded to what the cluster can draw', () => {
    assert.strictEqual(LY.clean('Beyoncé ’cause “yes”; [x]'), "Beyonce 'cause 'yes', (x)");
    assert.strictEqual(LY.clean('你好 hi'), 'hi');
});
check('the car\'s metadata, typed values unwrapped', () => {
    assert.deepStrictEqual(LY.metaOf([{ key: 'TITLE', value: { stringValue: 'Song' } }, { key: 'ARTIST', value: { stringValue: 'Band' } }]), { title: 'Song', artist: 'Band', album: '' });
    assert.strictEqual(LY.metaOf([{ key: 'ARTIST', value: { stringValue: 'Band' } }]), null);
});
check('the line sung now and the next, from the car\'s time', () => {
    LY._put('CarPlayMedia', 'currentItemMetadata', [{ key: 'TITLE', value: { stringValue: 'Song' } }, { key: 'ARTIST', value: { stringValue: 'Band' } }]);
    LY._put('CarPlayMedia', 'playerState', 'PLAYER_STATE_PAUSE');
    LY._put('CarPlayMedia', 'currentItemTime', { elapsed: 6000, total: 180000 });
    LY._cache.set('Song|Band', { state: 'synced', at: Date.now(), lines: LY.parseLrc('[00:01.00]One\n[00:05.00]Two\n[00:09.00]Three') });
    const l = LY.lines();
    assert.strictEqual(l.now, 'Two');
    assert.strictEqual(l.next, 'Three');
});
check('no synced lyrics: the song and artist instead', () => {
    LY._cache.set('Song|Band', { state: 'none', at: Date.now(), lines: [] });
    const l = LY.lines();
    assert.strictEqual(l.now + l.title + l.artist, 'SongBand');
});
console.log(ok + ' passed');
