// Run: node --test tests/   (needs ffprobe for the join check, which is skipped without it)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const MP3 = require('../mp3.js');

const fx = (f) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', f)));
const probe = (file) => { try { return +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString(); } catch (e) { return NaN; } };

test('reads tagged CBR, VBR and MPEG-2 files, without their ID3 tag and Xing header', () => {
  for (const [f, sr, want] of [['a.mp3', 44100, 0.6], ['b.mp3', 44100, 0.75], ['c.mp3', 44100, 0.9], ['d.mp3', 24000, 0.7]]) {
    const raw = fx(f), p = MP3.parse(raw);
    assert.ok(p, f);
    assert.equal(p.sr, sr, f);
    assert.ok(Math.abs(p.dur - want) < 0.08, `${f}: ${p.dur} vs ${want}`);      // encoder delay and padding add a few ms
    assert.equal(raw[0], 0x49);                                                 // the file starts with "ID3"…
    assert.equal(p.data[0], 0xff);                                              // …the data starts on a frame
    const h = MP3.header(p.data, 0), side = h.mpeg1 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17);
    const tag = String.fromCharCode(...p.data.subarray(4 + side, 8 + side));
    assert.ok(tag !== 'Xing' && tag !== 'Info', `${f} still has its ${tag} frame`);
  }
});

test('files with the same format share a key; others do not', () => {
  assert.equal(MP3.parse(fx('a.mp3')).key, MP3.parse(fx('b.mp3')).key);
  assert.notEqual(MP3.parse(fx('a.mp3')).key, MP3.parse(fx('d.mp3')).key);
});

test('joined files play for the sum of their lengths', (t) => {
  const parts = ['a.mp3', 'b.mp3', 'a.mp3'].map((f) => MP3.parse(fx(f)));
  const joined = Buffer.concat(parts.map((p) => Buffer.from(p.data)));
  const out = path.join(require('node:os').tmpdir(), 'tilawa-joined.mp3');
  fs.writeFileSync(out, joined);
  const back = MP3.parse(new Uint8Array(joined));
  const sum = parts.reduce((n, p) => n + p.dur, 0);
  assert.ok(Math.abs(back.dur - sum) < 0.001);
  const d = probe(out);
  if (Number.isNaN(d)) { t.skip('ffprobe not installed'); return; }
  assert.ok(Math.abs(d - sum) < 0.1, `ffprobe ${d} vs ${sum}`);
});

test('the bundled dua recordings parse', () => {
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'dua'))) {
    const p = MP3.parse(new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'dua', f))));
    assert.ok(p && p.dur > 3 && p.dur < 60, f);
  }
});

test('junk and empty input are refused, not crashed on', () => {
  assert.equal(MP3.parse(new Uint8Array(0)), null);
  assert.equal(MP3.parse(new Uint8Array(5000).fill(7)), null);
  assert.equal(MP3.parse(new TextEncoder().encode('<html>404 not found</html>')), null);
});
