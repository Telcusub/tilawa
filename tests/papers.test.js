// The page colours: everything written on them must be easy to read. Run: node --test tests/
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8'), at = src.indexOf('const PAPERS = ');
const PAPERS = Function('return ' + src.slice(at + 15, src.indexOf('\n};', at) + 2))();
const lum = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('nine papers, each easy to read, on the ayah being recited too', () => {
  assert.equal(Object.keys(PAPERS).length, 9);
  for (const [id, c] of Object.entries(PAPERS)) {
    for (const bg of ['paper', 'hl', 'hold']) {
      assert.ok(ratio(c.ink, c[bg]) >= 7, `${id}: text on ${bg} ${ratio(c.ink, c[bg]).toFixed(1)}`);
      for (const k of ['allah', 'prophet']) assert.ok(ratio(c[k], c[bg]) >= 4.5, `${id}: ${k} on ${bg} ${ratio(c[k], c[bg]).toFixed(1)}`);
    }
    for (const [k, v] of [['acc', c.acc || c.main], ['soft', c.soft || '#3b4152'], ['note', c.note || '#7d5a0f']]) assert.ok(ratio(v, c.paper) >= 4.5, `${id}: ${k} ${ratio(v, c.paper).toFixed(1)}`);
    assert.ok(ratio('#f4efe0', c.main) >= 4.5 && ratio('#f0cf86', c.main) >= 4.5, `${id}: the meaning strip`);
  }
});
