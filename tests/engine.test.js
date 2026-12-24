// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const { SURAH, JUZ } = require('../meta.js');
const { RECITERS } = require('../reciters.js');
const { WHOLE } = require('../whole.js');
const TL = require('../engine.js');

function seeded(seed) { // small deterministic RNG (mulberry32)
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const take = (eng, n) => { const out = []; for (let i = 0; i < n; i++) { const t = eng.next(); if (!t) break; out.push(t); } return out; };
const all = (eng) => take(eng, 100000);
const key = (t) => `${t.s}:${t.a}`;

test('metadata is complete', () => {
  assert.equal(SURAH.length, 114);
  assert.equal(TL.TOTAL, 6236);
  assert.equal(JUZ.length, 30);
  assert.equal(SURAH[36][0], 'As-Saffat'); assert.equal(SURAH[36][4], 182);
  assert.equal(SURAH[49][0], 'Qaf'); assert.equal(SURAH[49][4], 45);
  assert.equal(SURAH[60][0], 'As-Saff'); assert.equal(SURAH[60][4], 14);
  for (let n = 1; n <= 6236; n++) { const [s, a] = TL.fromGlobal(n); assert.equal(TL.globalNo(s, a), n); }
  assert.deepEqual(TL.fromGlobal(1), [1, 1]); assert.deepEqual(TL.fromGlobal(6236), [114, 6]);
  assert.equal(TL.globalNo(2, 255), 262);   // Ayat al-Kursi is ayah 262 overall
});

test('reciter ids are unique and every reciter has a folder', () => {
  const ids = RECITERS.map((r) => r[0]);
  assert.equal(new Set(ids).size, ids.length);
  for (const r of RECITERS) { assert.ok(WHOLE[r[0]] ? r[3] === '' : r[3] && !/\s/.test(r[3]), r[0]); assert.equal(r.length, 6); }
});

test('As-Saffat then Qaf, both ways: basmala, every ayah, then the reverse', () => {
  const eng = new TL.Engine({ items: [{ k: 's', s: 37 }, { k: 's', s: 50 }], order: 'both', loop: false }, { rec: () => 'husary' });
  const t = all(eng);
  assert.equal(t.length, 2 * (183 + 46));      // each surah: basmala + ayahs, played twice
  assert.equal(key(t[0]), '37:0'); assert.equal(key(t[1]), '37:1'); assert.equal(key(t[182]), '37:182');
  assert.equal(key(t[183]), '50:0'); assert.equal(key(t[228]), '50:45');
  assert.equal(key(t[229]), '50:0');           // then vice versa: Qaf first
  assert.equal(key(t[229 + 46]), '37:0'); assert.equal(key(t[t.length - 1]), '37:182');
  assert.ok(t.every((x) => x.rec === 'husary'));
  assert.ok(t[182].last && t[1 + 0].a === 1 && t[0].first);
});

test('vice versa plays the list backwards; loop keeps going', () => {
  const eng = new TL.Engine({ items: [{ k: 'r', s: 112, a: 1, b: 4 }, { k: 'r', s: 113, a: 1, b: 5 }], order: 'rev', loop: true });
  const t = take(eng, 40).map(key);
  assert.deepEqual(t.slice(0, 11), ['113:0', '113:1', '113:2', '113:3', '113:4', '113:5', '112:0', '112:1', '112:2', '112:3', '112:4']);
  assert.equal(t[11], '113:0');                 // looped
  assert.equal(t.length, 40);
});

test('no basmala for Al-Fatiha and At-Tawbah, none mid-surah, and it can be turned off', () => {
  const k = (m, o) => all(new TL.Engine(m, o)).map(key);
  assert.equal(k({ items: [{ k: 's', s: 1 }] })[0], '1:1');
  assert.equal(k({ items: [{ k: 's', s: 9 }] })[0], '9:1');
  assert.equal(k({ items: [{ k: 'r', s: 2, a: 255, b: 257 }] }).join(), '2:255,2:256,2:257');
  assert.equal(k({ items: [{ k: 's', s: 114 }] }, { basmala: false })[0], '114:1');
});

test('a juz crosses surahs and gets a basmala at each new surah', () => {
  const t = all(new TL.Engine({ items: [{ k: 'j', j: 30 }] }));
  assert.equal(key(t[0]), '78:0'); assert.equal(key(t[t.length - 1]), '114:6');
  const ayahs = t.filter((x) => x.a > 0).length;
  assert.equal(ayahs, 564);                     // Juz 30: 78:1 to 114:6
  assert.equal(t.filter((x) => x.a === 0).length, 37);
  const j1 = all(new TL.Engine({ items: [{ k: 'j', j: 1 }] }));
  assert.equal(key(j1[0]), '1:1'); assert.equal(key(j1[j1.length - 1]), '2:141');
  const j2 = all(new TL.Engine({ items: [{ k: 'j', j: 2 }] }));
  assert.equal(key(j2[0]), '2:142');
});

test('random ayah, passage and surah stay inside their scope', () => {
  const rng = seeded(7);
  const amma = new TL.Engine({ items: [{ k: 'ra', sc: 'j:30' }], loop: true }, { rng });
  for (const t of take(amma, 3000)) assert.ok(t.s >= 78 && t.a >= 0, key(t));
  const sur = new TL.Engine({ items: [{ k: 'ra', sc: 's:2' }], loop: true }, { rng });
  for (const t of take(sur, 500)) assert.ok(t.s === 2 && t.a >= 0 && t.a <= 286);   // a = 0: basmala before a random 2:1
  const md = new TL.Engine({ items: [{ k: 'ra', sc: 'mk' }], loop: true }, { rng });
  for (const t of take(md, 2000)) assert.equal(SURAH[t.s - 1][5], 'M');
  const pass = new TL.Engine({ items: [{ k: 'rp', sc: 'all', n: 5 }], loop: true }, { rng });
  let run = [];
  for (const t of take(pass, 3000)) {
    if (t.first) run = [];
    run.push(t);
    if (t.last) {
      const ay = run.filter((x) => x.a > 0);
      assert.ok(ay.length >= 1 && ay.length <= 5);
      for (let i = 1; i < ay.length; i++) { assert.equal(ay[i].s, ay[0].s); assert.equal(ay[i].a, ay[i - 1].a + 1); }
    }
  }
  const range = new TL.Engine({ items: [{ k: 'rp', sc: 'j:28-30', n: 10 }], loop: true }, { rng });
  for (const t of take(range, 3000)) assert.ok(TL.juzOf(t.s, Math.max(1, t.a)) >= 28);
});

test('random surah plays every surah in scope once before repeating', () => {
  const eng = new TL.Engine({ items: [{ k: 'rs', sc: 'j:30' }], loop: true }, { rng: seeded(3) });
  const firsts = [];
  for (let i = 0; i < 20000 && firsts.length < 74; i++) { const t = eng.next(); if (t.first) firsts.push(t.s); }
  const round1 = firsts.slice(0, 37), round2 = firsts.slice(37, 74);
  assert.equal(new Set(round1).size, 37); assert.equal(new Set(round2).size, 37);
  assert.ok(round1.every((s) => s >= 78 && s <= 114));
  assert.notEqual(round1[36], round2[0]);
  for (let i = 1; i < firsts.length; i++) assert.notEqual(firsts[i], firsts[i - 1]);
});

test('shuffle covers every item each round and never repeats an item back to back', () => {
  const items = [36, 55, 56, 67, 18].map((s) => ({ k: 'r', s, a: 1, b: 1 }));
  const eng = new TL.Engine({ items, order: 'shuf', loop: true }, { rng: seeded(11), basmala: false });
  const seq = take(eng, 500).map((t) => t.s);
  for (let r = 0; r < 100; r++) assert.equal(new Set(seq.slice(r * 5, r * 5 + 5)).size, 5);
  for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1]);
});

test('reciter: item beats mix, rotation changes reciter per item, default otherwise', () => {
  const eng = new TL.Engine({ items: [{ k: 'r', s: 1, a: 1, b: 2, rec: 'minshawi' }, { k: 'r', s: 1, a: 3, b: 4 }], rec: 'maher' }, { rec: () => 'husary' });
  assert.deepEqual(all(eng).map((t) => t.rec), ['minshawi', 'minshawi', 'maher', 'maher']);
  const rot = new TL.Engine({ items: [{ k: 's', s: 112 }], rec: 'rot', loop: true }, { rng: seeded(5) });
  const recs = [];
  for (const t of take(rot, 50)) if (t.first) recs.push(t.rec);
  for (let i = 1; i < recs.length; i++) assert.notEqual(recs[i], recs[i - 1]);
  for (const t of take(rot, 50)) assert.ok(TL.REC[t.rec] && t.rec !== 'walk');
  const rot2 = new TL.Engine({ items: [{ k: 's', s: 112 }, { k: 's', s: 113 }] }, { rec: () => 'rot', rng: seeded(2) });
  const r2 = all(rot2); assert.notEqual(r2[0].rec, r2[r2.length - 1].rec); assert.equal(r2[0].rec, r2[1].rec);
  const def = new TL.Engine({ items: [{ k: 's', s: 112 }] }, { rec: () => 'sudais' });
  assert.ok(all(def).every((t) => t.rec === 'sudais'));
});

test('peek shows the next track without taking it; skipItem jumps to the next item', () => {
  const eng = new TL.Engine({ items: [{ k: 's', s: 112 }, { k: 's', s: 113 }] });
  const p = eng.peek(); assert.equal(key(p), '112:0'); assert.equal(eng.next(), p);
  eng.next(); eng.peek(); eng.skipItem();
  assert.equal(key(eng.next()), '113:0');
  take(eng, 5); assert.equal(eng.next(), null); assert.equal(eng.peek(), null);
  const e2 = new TL.Engine({ items: [{ k: 's', s: 112 }, { k: 's', s: 113 }, { k: 's', s: 114 }] });
  take(e2, 5); assert.equal(key(e2.peek()), '113:0'); e2.skipItem();   // the last ayah is playing and 113 is preloaded
  assert.equal(key(e2.next()), '113:0');
});

test('empty mixes end at once, even with loop on', () => {
  assert.equal(new TL.Engine({ items: [], loop: true }).next(), null);
  assert.equal(new TL.Engine(null).next(), null);
});

test('save and restore resume at the same ayah', () => {
  const mix = { items: [{ k: 's', s: 37 }, { k: 's', s: 50 }], order: 'shuf', loop: true };
  const a = new TL.Engine(mix, { rng: seeded(9) });
  let t; for (let i = 0; i < 230; i++) t = a.next();
  const st = JSON.parse(JSON.stringify(a.save()));
  const b = new TL.Engine(mix, { rng: seeded(1) });
  assert.ok(b.restore(st, t.s, t.a, t.rec));
  assert.equal(key(b.next()), key(t));          // resumes by replaying the ayah it stopped in
  for (let i = 0; i < 300; i++) assert.equal(key(a.next()), key(b.next()));
  const r = new TL.Engine({ items: [{ k: 'rs', sc: 'all' }], loop: true });
  assert.ok(r.restore({ plan: [0], pi: 1, cycle: 0 }, 36, 10, 'husary'));
  assert.equal(key(r.next()), '36:10'); assert.equal(r.next().rec, 'husary');
  assert.equal(r.restore({ plan: [5], pi: 1 }, 36, 10), false);
});

test('audio sources: EveryAyah first, lighter folder, then the CDN; basmala is 001001', () => {
  const u = TL.sources({ s: 37, a: 1, rec: 'alafasy' });
  assert.equal(u[0], 'https://everyayah.com/data/Alafasy_128kbps/037001.mp3');
  assert.equal(u[1], 'https://everyayah.com/data/Alafasy_64kbps/037001.mp3');
  assert.equal(u[2], `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${TL.globalNo(37, 1)}.mp3`);
  assert.equal(TL.sources({ s: 37, a: 1, rec: 'alafasy' }, true)[0], 'https://everyayah.com/data/Alafasy_64kbps/037001.mp3');
  assert.equal(TL.sources({ s: 50, a: 0, rec: 'ghamdi' })[0], 'https://everyayah.com/data/Ghamadi_40kbps/001001.mp3');
  assert.equal(TL.sources({ s: 50, a: 0, rec: 'ghamdi' }).length, 1);
  assert.equal(TL.sources({ s: 114, a: 6, rec: 'nobody' })[0], 'https://everyayah.com/data/Alafasy_128kbps/114006.mp3');
});

test('cleanMix repairs bad input', () => {
  const m = TL.cleanMix({ name: 'x'.repeat(100), order: 'zig', rec: 'nobody', items: [{ k: 'r', s: 999, a: 50, b: 2 }, { k: 'zz' }, { k: 'ra', sc: '<script>' }, { k: 'rp', n: 500 }] });
  assert.equal(m.name.length, 60); assert.equal(m.order, 'fwd'); assert.equal(m.rec, '');
  assert.deepEqual(m.items, [{ k: 'r', s: 114, a: 2, b: 6 }, { k: 'ra', sc: 'all' }, { k: 'rp', sc: 'all', n: 50 }]);
  assert.equal(TL.mixSummary({ items: [{ k: 's', s: 37 }, { k: 's', s: 50 }], order: 'both', loop: true }), '37 As-Saffat → 50 Qaf · Both ways · Loop');
});

test('every text file matches its surah', () => {
  const fs = require('node:fs'), path = require('node:path');
  for (let s = 1; s <= 114; s++) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'text', String(s).padStart(3, '0') + '.json'), 'utf8'));
    for (const k of ['ar', 'so', 'en']) { assert.equal(d[k].length, SURAH[s - 1][4], `${s} ${k}`); assert.ok(d[k].every((x) => x && x.length), `${s} ${k}`); }
    if (s !== 1 && s !== 9) assert.ok(!d.ar[0].includes('ٱلرَّحِیمِ') || s === 27, `basmala left in ${s}:1`);
  }
});

test('order and loop can change while playing', () => {
  const items = [112, 113, 114].map((s) => ({ k: 's', s }));
  const eng = new TL.Engine({ items, order: 'fwd', loop: false }, { basmala: false });
  take(eng, 2); eng.peek();                  // inside 112
  eng.setOrder('rev');                       // 112 finishes, then the rest in reverse order: 114, 113, 112
  const rest = all(eng).map(key);
  assert.deepEqual(rest.slice(0, 3), ['112:3', '112:4', '114:1']);
  assert.ok(rest.indexOf('113:1') > rest.indexOf('114:6'));
  const e2 = new TL.Engine({ items, order: 'fwd', loop: false }, { basmala: false });
  take(e2, 4); assert.equal(key(e2.peek()), '113:1');   // last ayah of 112 playing, 113 preloaded
  e2.setOrder('rev');
  assert.equal(all(e2).map(key)[0], '114:1');
  const e3 = new TL.Engine({ items: [{ k: 'r', s: 1, a: 1, b: 2 }] });
  assert.equal(all(e3).length, 2); e3.setLoop(true); assert.equal(key(e3.next()), '1:1');
});

test('dua items: one track each, same-site audio, and they survive cleanMix and resume', () => {
  const { RUQYAH, DUAS } = require('../duas.js');
  const m = TL.cleanMix(RUQYAH);
  assert.equal(m.items.length, RUQYAH.items.length);
  assert.ok(m.items.filter((it) => it.k === 'd').every((it) => DUAS[it.d]));
  const eng = new TL.Engine({ items: [{ k: 'r', s: 112, a: 1, b: 2 }, { k: 'd', d: 86 }, { k: 'd', d: 148 }] });
  const t = all(eng);
  assert.deepEqual(t.map((x) => (x.d ? 'd' + x.d : key(x))), ['112:0', '112:1', '112:2', 'd86', 'd148']);
  assert.ok(t[3].first && t[3].last);
  assert.deepEqual(TL.sources(t[3]), ['dua/86.mp3']);
  assert.equal(TL.itemLabel({ k: 'd', d: 86 }).startsWith('Dua: In the name of Allah'), true);
  assert.equal(TL.cleanItem({ k: 'd', d: 9999 }), null);
  const r = new TL.Engine({ items: [{ k: 'r', s: 112, a: 1, b: 2 }, { k: 'd', d: 86 }, { k: 'd', d: 148 }] });
  assert.ok(r.restore({ plan: [0, 1, 2], pi: 2, cycle: 0 }, 0, 0, ''));
  assert.equal(r.next().d, 86); assert.equal(r.next().d, 148);
});

test('itemSt marks the point just after an item started, and load() goes back to it', () => {
  const eng = new TL.Engine({ items: [112, 113, 114].map((s) => ({ k: 's', s })), loop: true }, { basmala: false });
  const first = eng.next(); const st = eng.itemSt;          // inside 112
  take(eng, 10);                                             // now in 114
  eng.load(st);                                              // as if 112 had just finished
  assert.equal(key(eng.next()), '113:1');
  eng.load(st); eng.playIdx = 0; eng.setOrder('rev');        // 112 playing, the rest of the round reversed
  assert.equal(key(eng.next()), '114:1');
  assert.equal(first.s, 112);
  const st2 = eng.save(); st2.plan.push(99);                 // save() is a copy, not a live reference
  assert.notEqual(eng.plan.length, st2.plan.length);
});

test('a reciter picked while playing wins from the next track on, over the mix and item reciters', () => {
  const eng = new TL.Engine({ items: [{ k: 'r', s: 112, a: 1, b: 4 }, { k: 'r', s: 113, a: 1, b: 2, rec: 'minshawi' }, { k: 'd', d: 86 }], rec: 'maher' }, { rec: () => 'alafasy', basmala: false });
  const a = take(eng, 2);
  assert.ok(a.every((t) => t.rec === 'maher'));
  eng.setLiveRec('ayyub');
  const rest = all(eng);
  assert.deepEqual(rest.map((t) => (t.d ? 'd' : t.rec)), ['ayyub', 'ayyub', 'ayyub', 'ayyub', 'd']);
  const again = new TL.Engine({ items: [{ k: 's', s: 112 }] }, { rec: () => 'alafasy' });
  assert.equal(again.next().rec, 'alafasy');          // a fresh start forgets the live choice
  const rot = new TL.Engine({ items: [112, 113, 114].map((s) => ({ k: 's', s })) }, { rng: seeded(4), rec: () => 'alafasy', basmala: false });
  take(rot, 2); rot.setLiveRec('rot');
  const r = all(rot);
  assert.ok(r.slice(0, 2).every((t) => t.rec === 'alafasy'));   // the surah playing keeps its reciter…
  assert.ok(r.filter((t) => t.s === 113).every((t) => t.rec !== 'alafasy' && t.rec === r.find((x) => x.s === 113).rec));   // …then a new one per surah
  eng.setLiveRec('nobody');
  assert.equal(eng.liveRec, 'ayyub');
});

test('one-file-per-surah reciters: a start for every ayah, in order, inside the file', () => {
  for (const [id, w] of Object.entries(WHOLE)) {
    assert.ok(TL.REC[id], id); assert.equal(w.t.length, 114); assert.equal(w.size.length, 114); assert.equal(w.head.length, 114);
    let n = 0;
    for (let s = 1; s <= 114; s++) {
      const last = SURAH[s - 1][4], x = TL.span(id, s, 1, last);
      assert.equal(x.marks.length, last, `${id} ${s}`); n += last;
      for (let i = 1; i < last; i++) assert.ok(x.marks[i] - x.marks[i - 1] > 0.4, `${id} ${s}:${i + 1}`);
      assert.ok(x.marks[last - 1] + 0.5 < (w.size[s - 1] - w.head[s - 1]) / (w.kbps / 8) / 1000, `${id} ${s} ends inside the file`);
      assert.equal(x.to, Infinity); assert.equal(x.until, w.size[s - 1] - 1);
      if (s !== 1 && s !== 9) assert.ok(x.marks[0] > 2.8 && x.marks[0] < 5.5, `${id} ${s}: the basmala comes before ayah 1`);
    }
    assert.equal(n, 6236);
  }
});

test('span: where ayahs sit in a surah file, in seconds and bytes', () => {
  const w = WHOLE.sufi, a = TL.span('sufi', 112, 0, 2), b = TL.span('sufi', 112, 3, 4), one = TL.span('sufi', 112, 3, 3);
  assert.equal(a.url, 'https://server16.mp3quran.net/soufi/Rewayat-Hafs-A-n-Assem/112.mp3');
  assert.equal(a.marks[0], 0); assert.equal(a.marks.length, 3); assert.equal(a.from, w.head[111]);
  assert.ok(Math.abs(a.to - b.marks[0] - 0.07) < 1e-9);              // a piece ends just inside the pause before the next ayah
  assert.ok(Math.abs((a.until - w.head[111]) / 16000 - a.to) < 0.001);
  assert.ok(Math.abs((b.from - w.head[111]) / 16000 - (b.marks[0] - 0.06)) < 0.001);
  assert.ok(one.to < Infinity && one.until < b.until);
  assert.equal(TL.span('alafasy', 112, 1, 4), null);
  assert.deepEqual(TL.sources({ s: 112, a: 2, rec: 'sufi' }), [a.url]);
  assert.deepEqual(TL.sources({ s: 112, a: 0, rec: 'sufi' }), [a.url]);   // the basmala is the one he recites in that surah
});
