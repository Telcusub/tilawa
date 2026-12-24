// The printed mushaf: page plan and page files. Run: node --test tests/
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const M = require('../mushaf.js'), { SURAH, JUZ, SAJDA } = require('../meta.js');
const file = (p) => path.join(__dirname, '../data/mushaf', String(p).padStart(3, '0') + '.bin');
const read = (p) => M.decode(fs.readFileSync(file(p)));

test('page plan: well-known pages of the Madinah mushaf', () => {
  for (const [s, a, p] of [[1, 1, 1], [2, 1, 2], [2, 255, 42], [2, 286, 49], [3, 1, 50], [9, 1, 187], [18, 1, 293], [36, 1, 440], [55, 1, 531], [67, 1, 562], [78, 1, 582], [112, 1, 604], [114, 6, 604]]) assert.equal(M.pageOf(s, a), p, `${s}:${a}`);
  assert.equal(M.pageOf(36, 0), 440);                                 // the basmala is on its surah's page
  assert.equal(M.pageOf(...JUZ[29]), 582); assert.equal(M.pageOf(...JUZ[1]), 22);
  assert.deepEqual(M.firstOf(604), [112, 1]); assert.deepEqual(M.lastOf(604), [114, 6]); assert.deepEqual(M.lastOf(1), [1, 7]);
  assert.equal(M.NAME.length, 114); assert.equal(M.NAME[35], 'يس');
});

test('page plan: juz, hizb and quarter marks', () => {
  const all = []; for (let p = 1; p <= 604; p++) all.push(...M.quartersOn(p).map((q) => ({ ...q, p })));
  assert.equal(all.length, 240); assert.deepEqual(all.map((q) => q.q), [...Array(240).keys()]);
  JUZ.forEach(([s, a], j) => { const q = all[j * 8]; assert.deepEqual([q.s, q.a], [s, a], `juz ${j + 1}`); });
  assert.deepEqual([all[1].s, all[1].a], [2, 26]); assert.deepEqual([all[4].s, all[4].a], [2, 75]);   // a quarter of hizb 1; hizb 2
  const heads = []; for (let p = 1; p <= 604; p++) heads.push(...M.headsOn(p).map((h) => { assert.equal(M.pageOf(h.s, 1), p, `heading of ${h.s}`); return h.s; }));
  assert.deepEqual(heads, [...Array(114).keys()].map((i) => i + 1));
});

test('every page file: the right ayahs, whole, each with its place on the page', () => {
  let n = 0; const seen = new Set();
  for (let p = 1; p <= 604; p++) {
    const d = read(p), f = M.no(...M.firstOf(p)), l = M.no(...M.lastOf(p));
    assert.ok(d.end, `page ${p} read to its end`);
    assert.deepEqual(d.ayahs.map((o) => M.no(o.s, o.a)), Array.from({ length: l - f + 1 }, (_, i) => f + i), `page ${p}`);
    assert.equal(d.marks.length, d.ayahs.length, `page ${p}: one medallion for each ayah`);
    assert.ok(d.ink.length > 60 && d.nums.length >= d.ayahs.length, `page ${p} has its text`);
    const c = M.crop(p);
    for (const o of d.ayahs) {
      seen.add(o.s + ':' + o.a); n++;
      assert.ok(o.r.length, `${o.s}:${o.a}`);
      for (const [x, y, w, h] of o.r) assert.ok(w > 1 && h > 4 && x >= 0 && y >= 0 && x + w <= 346 && y + h <= 551, `${o.s}:${o.a}`);
      const last = o.r[o.r.length - 1];                              // the medallion sits on the ayah's last line
      assert.ok(d.marks.some(([x, y]) => x > last[0] - 14 && x < last[0] + last[2] + 14 && y > last[1] + last[3] - 40 && y < last[1] + last[3] + 6), `${o.s}:${o.a} medallion`);
    }
    for (const [x, y] of d.marks) assert.ok(x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h, `page ${p}: inside the part that is shown`);
  }
  assert.equal(n, 6236); assert.equal(seen.size, 6236);
  assert.equal(SAJDA.length, 15);
  assert.equal(SURAH.length, 114);
});

test('a damaged page file is refused', () => {
  assert.throws(() => M.decode(Buffer.from('<!doctype html>')));
});
