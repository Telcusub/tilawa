// The Name of Allah and the names of the prophets: which words they are, and which outlines on the printed pages. Run: node --test tests/
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const N = require('../names.js'), M = require('../mushaf.js');
const TEXT = Array.from({ length: 114 }, (_, s) => JSON.parse(fs.readFileSync(path.join(__dirname, '../data/text', String(s + 1).padStart(3, '0') + '.json'))).ar);
const ALL = TEXT.flatMap((ar, s) => ar.flatMap((x, i) => N.find(s + 1, i + 1, x).map((m) => ({ s: s + 1, a: i + 1, w: N.words(x)[m.i], ...m }))));
const count = (n) => ALL.filter((x) => x.n === n).length;

test('Allah: 2,699 places and «اللهم» 5 times', () => {
  assert.equal(count('Allah'), 2704);
  assert.equal(ALL.filter((x) => N.bare(x.w) === 'اللهم').length, 5);
  for (const [s, a, w] of [[62, 11, 'اللهو'], [77, 31, 'اللهب'], [92, 12, 'للهدي']]) assert.ok(TEXT[s - 1][a - 1].split(' ').some((x) => N.bare(x) === w) && !ALL.some((x) => x.s === s && x.a === a && N.bare(x.w) === w), w);
});

test('the prophets: as many as the well-known counts', () => {
  const want = { Adam: 25, Idris: 2, Nuh: 43, Hud: 7, Salih: 9, Ibrahim: 69, Lut: 27, Ismail: 12, Ishaq: 17, Yaqub: 16, Yusuf: 27, Ayyub: 4, Shuayb: 11, Musa: 136, Harun: 19, Dawud: 16, Sulayman: 17,
    Ilyas: 2, Alyasa: 2, Yunus: 4, Zakariyya: 7, Yahya: 5, Isa: 25, Kifl: 2, Muhammad: 4, Ahmad: 1, Masih: 11, Nun: 1, Ilyasin: 1, Israil: 2 };   // Harun is 20 with 19:28, another man of that name
  for (const n in want) assert.equal(count(n), want[n], n);
  assert.equal(ALL.filter((x) => x.k === 2).length, Object.values(want).reduce((a, b) => a + b) + 4);        // ذا النون, ذا الكفل twice and إل ياسين are two words
});

test('words that only look like a name are left alone', () => {
  const at = (s, a, n) => ALL.some((x) => x.s === s && x.a === a && (!n || x.n === n));
  assert.ok(!at(2, 111, 'Hud') && !at(2, 135, 'Hud') && !at(2, 140, 'Hud'), 'هودا: Jews');
  assert.ok(!at(7, 189, 'Salih') && !at(18, 110, 'Salih') && !at(66, 4, 'Salih'), 'صالح: righteous');
  assert.ok(!at(8, 42, 'Yahya') && !at(20, 74) && !at(87, 13), 'يحيى: lives');
  assert.ok(!at(19, 28) && !at(2, 40, 'Israil') && at(19, 58, 'Israil') && count('Israil') === 2 && at(3, 93, 'Israil'));
});

test('taking the text apart and putting it together changes no letter', () => {
  TEXT.forEach((ar) => ar.forEach((x) => assert.equal(N.words(x).join(' '), x)));
  for (const x of ALL) { assert.ok(x.c >= 0 && x.c < x.w.length); assert.ok(['', 'وَ', 'أَ', 'ءَ'].includes(x.w.slice(0, x.c)), x.w); }
});

test('the printed pages: every name has its outlines, none twice, and the pages agree with the text', () => {
  let red = 0, green = 0;
  for (let p = 1; p <= 604; p++) {
    const d = M.decode(fs.readFileSync(path.join(__dirname, '../data/mushaf', String(p).padStart(3, '0') + '.bin'))), [r, g] = M.namesOn(p), all = r.concat(g);
    assert.equal(new Set(all).size, all.length, `page ${p}`); assert.ok(all.every((i) => i >= 0 && i < d.ink.length), `page ${p}`);
    const lo = M.no(...M.firstOf(p)), hi = M.no(...M.lastOf(p)), here = ALL.filter((x) => { const n = M.no(x.s, x.a); return n >= lo && n <= hi; });
    const bas = M.headsOn(p).filter((h) => h.s !== 1 && h.s !== 9).length, k1 = here.filter((x) => x.k === 1).length + bas, k2 = here.length - k1 + bas;
    assert.ok(k1 ? r.length >= 5 * k1 && r.length <= 14 * k1 : !r.length, `page ${p}: ${k1} times Allah, ${r.length} outlines`);
    assert.ok(k2 ? g.length >= 4 * k2 && g.length <= 21 * k2 : !g.length, `page ${p}: ${k2} prophets, ${g.length} outlines`);
    /* and each outline lies in the lines of an ayah that has such a name (or in a basmala) */
    const heads = M.headsOn(p).map((h) => h.y);
    [[r, 1], [g, 2]].forEach(([list, k]) => { const box = d.ayahs.filter((o) => here.some((x) => x.k === k && x.s === o.s && x.a === o.a)).flatMap((o) => o.r);
      for (const i of list) { const x = d.ink[i][1] / 20, y = d.ink[i][2] / 20; assert.ok(box.some(([a, b, w, h]) => x > a - 8 && x < a + w + 8 && y > b - 12 && y < b + h + 12) || (k === 1 && heads.some((q) => y > q && y < q + (p < 3 ? 110 : 60))), `page ${p}, outline ${i}`); } });
    red += k1; green += k2;
  }
  assert.equal(red, 2816); assert.equal(green, 528);                    // 2,704 in the ayahs and 112 basmalas over the surahs
});
