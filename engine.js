/* Tilawa mix engine. Turns a mix into a stream of tracks, one ayah (or basmala) per track.
   No browser code in here, so the same file runs in the app and in the tests (tests/engine.test.js).

   A mix:  { id, name, items: [...], order: 'fwd' | 'rev' | 'both' | 'shuf', loop: bool, rec: '' | 'rot' | reciter id }
   Items:  { k: 's',  s }            whole surah
           { k: 'r',  s, a, b }      ayahs a..b of surah s
           { k: 'j',  j }            whole juz
           { k: 'ra', sc }           one random ayah from scope sc
           { k: 'rp', sc, n }        a random passage of n ayahs from scope sc
           { k: 'rs', sc }           a random whole surah from scope sc (no repeats until every surah in scope has played)
           { k: 'd',  d }            a dua recording (duas.js)
           any item may carry rec: reciter id, which wins over the mix reciter
   Scopes: 'all' | 'j:30' | 'j:28-30' | 's:2' | 'mk' (Makki surahs) | 'md' (Madani surahs)
   Order:  fwd = in order, rev = vice versa (last item first), both = in order then vice versa, shuf = new random order each round
   Track:  { s, a, rec, item, first, last }  a = 0 is the basmala before ayah 1; a dua track is { d, s: 0, a: 0 } */
(function (root) {
  // In the page, meta.js and reciters.js are loaded first and put their tables on window (they use var).
  const M = typeof module !== 'undefined' ? Object.assign({}, require('./meta.js'), require('./reciters.js'), require('./whole.js'), require('./duas.js')) : root;
  const { SURAH, JUZ, RECITERS } = M;
  const DUAS = M.DUAS || {}, WHOLE = M.WHOLE || {};
  const COUNT = SURAH.map((x) => x[4]);
  const START = [];
  let g = 1;
  for (const c of COUNT) { START.push(g); g += c; }
  const TOTAL = g - 1;
  const REC = {};
  for (const r of RECITERS) REC[r[0]] = { id: r[0], name: r[1], style: r[2], folder: r[3], lite: r[4], cdn: r[5], whole: WHOLE[r[0]] || null };

  const clampS = (s) => Math.min(114, Math.max(1, Math.round(+s) || 1));
  const globalNo = (s, a) => START[s - 1] + a - 1;
  function fromGlobal(n) {
    let lo = 0, hi = START.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (START[mid] <= n) lo = mid; else hi = mid - 1; }
    return [lo + 1, n - START[lo] + 1];
  }
  function juzRange(j1, j2) {          // global [first, last] ayah numbers of juz j1..j2
    j1 = Math.min(30, Math.max(1, j1 | 0)); j2 = Math.min(30, Math.max(j1, j2 | 0 || j1));
    const first = globalNo(JUZ[j1 - 1][0], JUZ[j1 - 1][1]);
    const last = j2 === 30 ? TOTAL : globalNo(JUZ[j2][0], JUZ[j2][1]) - 1;
    return [first, last];
  }
  function juzOf(s, a) { let j = 1; for (let i = 0; i < 30; i++) if (globalNo(JUZ[i][0], JUZ[i][1]) <= globalNo(s, a)) j = i + 1; return j; }
  function scopeRanges(sc) {           // list of global [first, last] ranges
    sc = String(sc || 'all');
    let m;
    if ((m = /^j:(\d+)(?:-(\d+))?$/.exec(sc))) return [juzRange(+m[1], +(m[2] || m[1]))];
    if ((m = /^s:(\d+)$/.exec(sc))) { const s = clampS(m[1]); return [[START[s - 1], START[s - 1] + COUNT[s - 1] - 1]]; }
    if (sc === 'mk' || sc === 'md') {
      const want = sc === 'mk' ? 'M' : 'D', out = [];
      SURAH.forEach((x, i) => { if (x[5] === want) out.push([START[i], START[i] + COUNT[i] - 1]); });
      return out;
    }
    return [[1, TOTAL]];
  }
  function scopeSurahs(sc) {           // surahs that start inside the scope; if none, the surahs it touches
    const ranges = scopeRanges(sc), starts = [], touch = [];
    for (let s = 1; s <= 114; s++) {
      const f = START[s - 1], l = f + COUNT[s - 1] - 1;
      if (ranges.some(([a, b]) => f >= a && f <= b)) starts.push(s);
      if (ranges.some(([a, b]) => f <= b && l >= a)) touch.push(s);
    }
    return starts.length ? starts : touch;
  }
  function scopeName(sc) {
    sc = String(sc || 'all');
    let m;
    if ((m = /^j:(\d+)(?:-(\d+))?$/.exec(sc))) return m[2] ? `Juz ${m[1]}–${m[2]}` : +m[1] === 30 ? 'Juz Amma (30)' : `Juz ${m[1]}`;
    if ((m = /^s:(\d+)$/.exec(sc))) return SURAH[clampS(m[1]) - 1][0];
    return sc === 'mk' ? 'Makki surahs' : sc === 'md' ? 'Madani surahs' : 'Whole Quran';
  }
  function randInRanges(ranges, rng) {
    const total = ranges.reduce((n, [a, b]) => n + b - a + 1, 0);
    let k = Math.floor(rng() * total);
    for (const [a, b] of ranges) { const len = b - a + 1; if (k < len) return a + k; k -= len; }
    return ranges[0][0];
  }
  function segmentsOfRange(first, last) { // split a global range at surah boundaries
    const out = [];
    let n = first;
    while (n <= last) {
      const [s, a] = fromGlobal(n), end = Math.min(last, START[s - 1] + COUNT[s - 1] - 1);
      out.push({ s, a, b: a + (end - n) });
      n = end + 1;
    }
    return out;
  }

  function itemLabel(it) {
    const nm = (s) => `${s} ${SURAH[s - 1][0]}`;
    switch (it.k) {
      case 's': return nm(it.s);
      case 'r': return it.a === it.b ? `${SURAH[it.s - 1][0]} ${it.s}:${it.a}` : `${SURAH[it.s - 1][0]} ${it.s}:${it.a}–${it.b}`;
      case 'j': return `Juz ${it.j}`;
      case 'ra': return `Random ayah · ${scopeName(it.sc)}`;
      case 'rp': return `Random ${it.n || 5} ayahs · ${scopeName(it.sc)}`;
      case 'rs': return `Random surah · ${scopeName(it.sc)}`;
      case 'd': return `Dua: ${DUAS[it.d] ? DUAS[it.d].t : it.d}`;
    }
    return '?';
  }
  const ORDER_NAME = { fwd: 'In order', rev: 'Vice versa', both: 'Both ways', shuf: 'Shuffle' };
  function mixSummary(mix) {
    const its = (mix.items || []).map(itemLabel);
    const list = its.length > 3 ? its.slice(0, 3).join(' · ') + ` +${its.length - 3}` : its.join(' → ');
    return [list || 'Empty', its.length > 1 ? ORDER_NAME[mix.order] || 'In order' : '', mix.loop ? 'Loop' : ''].filter(Boolean).join(' · ');
  }
  function cleanItem(it) {             // makes a saved or imported item safe to use
    if (!it || typeof it !== 'object') return null;
    const sc = /^(all|mk|md|j:\d{1,2}(-\d{1,2})?|s:\d{1,3})$/.test(String(it.sc)) ? String(it.sc) : 'all';
    const rec = REC[it.rec] ? it.rec : undefined;
    let o = null;
    switch (it.k) {
      case 's': o = { k: 's', s: clampS(it.s) }; break;
      case 'r': {
        const s = clampS(it.s), n = COUNT[s - 1];
        let a = Math.min(n, Math.max(1, it.a | 0 || 1)), b = Math.min(n, Math.max(1, it.b | 0 || a));
        if (b < a) [a, b] = [b, a];
        o = { k: 'r', s, a, b }; break;
      }
      case 'j': o = { k: 'j', j: Math.min(30, Math.max(1, it.j | 0 || 1)) }; break;
      case 'ra': o = { k: 'ra', sc }; break;
      case 'rp': o = { k: 'rp', sc, n: Math.min(50, Math.max(2, it.n | 0 || 5)) }; break;
      case 'rs': o = { k: 'rs', sc }; break;
      case 'd': if (DUAS[it.d]) o = { k: 'd', d: +it.d }; break;
    }
    if (o && rec) o.rec = rec;
    return o;
  }
  function cleanMix(m) {
    if (!m || typeof m !== 'object') return null;
    return {
      id: String(m.id || 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)).slice(0, 40),
      name: String(m.name || 'My mix').slice(0, 60),
      items: (Array.isArray(m.items) ? m.items : []).map(cleanItem).filter(Boolean).slice(0, 200),
      order: ORDER_NAME[m.order] ? m.order : 'fwd',
      loop: !!m.loop,
      rec: m.rec === 'rot' || REC[m.rec] ? m.rec : '',
    };
  }

  const pad3 = (n) => String(n).padStart(3, '0');
  const STARTS = {};
  function starts(id, s) {             // start of every ayah of surah s in this reciter's surah file, in ms
    const k = id + s;
    if (!STARTS[k]) { let at = 0; STARTS[k] = REC[id].whole.t[s - 1].split(' ').map((x) => (at += parseInt(x, 36))); }
    return STARTS[k];
  }
  /* Ayahs a..b of surah s, for a reciter who comes as one MP3 per surah (whole.js). a = 0 takes in the basmala he
     recites at the start of that surah. Returns { url, marks: start of each ayah in seconds, to: end in seconds
     (Infinity = the end of the file), from / until: the same piece as byte positions, size: of the whole file }. */
  function span(id, s, a, b) {
    const w = REC[id] && REC[id].whole;
    if (!w) return null;
    const t = starts(id, s), at = (x) => (x === 0 ? 0 : t[x - 1]), head = w.head[s - 1], size = w.size[s - 1], bpm = w.kbps / 8;   // bytes per ms: constant bit rate
    const marks = [];
    for (let x = a; x <= b; x++) marks.push(at(x) / 1000);
    const end = b < t.length ? t[b] + 70 : Infinity;       // 70 ms into the pause after it, so the last sound fades out by itself
    return { url: w.base + pad3(s) + '.mp3', marks, to: end / 1000, size, head, bpm,
      from: head + Math.max(0, Math.floor((at(a) - 60) * bpm)),        // 60 ms early: a decoder needs a frame or two to get going
      until: end === Infinity ? size - 1 : Math.min(size - 1, head + Math.ceil(end * bpm)) };
  }

  function sources(t, lite) {          // every URL worth trying for a track, best first
    if (t.d) return [`dua/${t.d}.mp3`];
    const r = REC[t.rec] || REC.alafasy;
    if (r.whole) return [r.whole.base + pad3(t.s) + '.mp3'];     // one file for the whole surah: span() says where the ayah is
    const s = t.a === 0 ? 1 : t.s, a = t.a === 0 ? 1 : t.a;   // the basmala is ayah 1:1 by the same reciter
    const file = pad3(s) + pad3(a) + '.mp3';
    const ea = (f) => `https://everyayah.com/data/${f}/${file}`;
    const out = [];
    if (lite && r.lite) out.push(ea(r.lite), ea(r.folder));
    else { out.push(ea(r.folder)); if (r.lite) out.push(ea(r.lite)); }
    if (r.cdn) for (const br of [128, 64, 192]) out.push(`https://cdn.islamic.network/quran/audio/${br}/${r.cdn}/${globalNo(s, a)}.mp3`);
    return out;
  }

  class Engine {
    /* opts: rng (0..1), basmala (default true), rec() -> default reciter id, pool -> reciter ids to rotate through */
    constructor(mix, opts = {}) {
      this.mix = cleanMix(mix) || cleanMix({ items: [] });
      this.rng = opts.rng || Math.random;
      this.basmala = opts.basmala !== false;
      this.defRec = opts.rec || (() => 'alafasy');
      this.pool = (opts.pool && opts.pool.length ? opts.pool : Object.keys(REC).filter((id) => /^(Murattal|Mujawwad)$/.test(REC[id].style)));   // rotation skips teaching and translation sets
      this.bags = {};
      this.lastRot = '';
      this.reset();
    }
    reset() { this.liveRec = ''; this.playIdx = -1; this.cycle = 0; this.plan = this.makePlan(); this.pi = 0; this.tracks = []; this.ti = 0; this.done = false; this.buf = null; this.curItem = -1; this.lastItem = -1; }
    makePlan() {
      const n = this.mix.items.length, idx = [...Array(n).keys()];
      switch (this.mix.order) {
        case 'rev': return idx.reverse();
        case 'both': return idx.concat(idx.slice().reverse());
        case 'shuf': {
          for (let i = n - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
          if (n > 1 && idx[0] === this.lastItem) [idx[0], idx[1]] = [idx[1], idx[0]];   // no item twice in a row across rounds
          return idx;
        }
        default: return idx;
      }
    }
    pickRec(it) {
      if (this.liveRec && this.liveRec !== 'rot') return this.liveRec;
      if (!this.liveRec && it.rec && REC[it.rec]) return it.rec;
      if ((this.liveRec || this.mix.rec || this.defRec()) === 'rot') {   // a different reciter for each item
        const pool = this.pool.filter((id) => id !== this.lastRot);
        this.lastRot = pool[Math.floor(this.rng() * pool.length)] || this.pool[0];
        return this.lastRot;
      }
      if (REC[this.mix.rec]) return this.mix.rec;
      const d = this.defRec();
      return REC[d] ? d : 'alafasy';
    }
    drawSurah(sc) {                    // shuffle bag: every surah in scope once before any repeats
      const key = String(sc);
      let bag = this.bags[key];
      if (!bag || !bag.left.length) {
        const all = scopeSurahs(sc), left = all.slice();
        for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
        if (bag && left.length > 1 && left[left.length - 1] === bag.last) [left[0], left[left.length - 1]] = [left[left.length - 1], left[0]];
        bag = this.bags[key] = { left, last: bag ? bag.last : 0 };
      }
      bag.last = bag.left.pop();
      return bag.last;
    }
    segments(it) {
      const rng = this.rng;
      switch (it.k) {
        case 's': return [{ s: it.s, a: 1, b: COUNT[it.s - 1] }];
        case 'r': return [{ s: it.s, a: it.a, b: it.b }];
        case 'j': { const [f, l] = juzRange(it.j, it.j); return segmentsOfRange(f, l); }
        case 'ra': { const [s, a] = fromGlobal(randInRanges(scopeRanges(it.sc), rng)); return [{ s, a, b: a }]; }
        case 'rp': {
          const ranges = scopeRanges(it.sc), n = it.n || 5, start = randInRanges(ranges, rng);
          const [s, a] = fromGlobal(start), rangeEnd = ranges.find(([x, y]) => start >= x && start <= y)[1];
          const end = Math.min(START[s - 1] + COUNT[s - 1] - 1, rangeEnd, start + n - 1);
          return [{ s, a, b: a + end - start }];
        }
        case 'rs': { const s = this.drawSurah(it.sc); return [{ s, a: 1, b: COUNT[s - 1] }]; }
      }
      return [];
    }
    expand(it, idx) {
      if (it.k === 'd') return [{ d: it.d, s: 0, a: 0, rec: '', item: idx, first: true, last: true }];
      const rec = this.pickRec(it), out = [];
      for (const sg of this.segments(it)) {
        if (this.basmala && sg.a === 1 && sg.s !== 1 && sg.s !== 9) out.push({ s: sg.s, a: 0, rec, item: idx });
        for (let a = sg.a; a <= sg.b; a++) out.push({ s: sg.s, a, rec, item: idx, segEnd: sg.b });
      }
      if (out.length) { out[0].first = true; out[out.length - 1].last = true; }
      return out;
    }
    advance() {
      if (!this.mix.items.length) return false;
      if (this.pi >= this.plan.length) {
        if (!this.mix.loop) return false;
        this.cycle++; this.plan = this.makePlan(); this.pi = 0;
      }
      const idx = this.plan[this.pi++];
      this.lastItem = idx; this.curItem = idx;
      this.tracks = this.expand(this.mix.items[idx], idx); this.ti = 0;
      this.itemSt = this.save();           // how to get back to this item later (resume, live order changes)
      return true;
    }
    produce() {
      for (let guard = 0; guard < 500; guard++) {
        if (this.ti < this.tracks.length) return this.tracks[this.ti++];
        if (this.done || !this.advance()) { this.done = true; return null; }
      }
      this.done = true; return null;
    }
    peek() { if (this.buf === null) this.buf = this.produce() || false; return this.buf || null; }
    next() {
      let t;
      if (this.buf !== null) { t = this.buf || null; this.buf = null; } else t = this.produce();
      if (t) this.playIdx = t.item;
      return t;
    }
    /* Order change while playing: the item that is playing finishes, then the items not yet played
       in this round follow in the new order. Later rounds use the new order in full. */
    setOrder(order) {
      if (!ORDER_NAME[order]) return;
      const ahead = !!(this.buf && this.buf.first);              // the next item is already loaded
      const playPos = this.playIdx < 0 ? -1 : this.pi - (ahead ? 2 : 1);
      const played = this.plan.slice(0, playPos + 1);
      this.mix.order = order;
      const rest = this.makePlan();
      for (const i of played) { const at = rest.indexOf(i); if (at >= 0) rest.splice(at, 1); }
      this.plan = played.concat(rest);
      this.pi = played.length;
      if (ahead) { this.buf = null; this.tracks = []; this.ti = 0; }
      this.done = false;
    }
    setLoop(on) { this.mix.loop = !!on; if (on) this.done = false; }
    /* Reciter changed while playing: from now on it wins over the mix's and the items' own reciters
       (until the mix is started again). Tracks not handed out yet switch too. */
    setLiveRec(id) {
      if (id !== 'rot' && !REC[id]) return;
      this.liveRec = id;
      if (id !== 'rot') for (let k = this.ti; k < this.tracks.length; k++) if (!this.tracks[k].d) this.tracks[k].rec = id;
      if (this.buf && !this.buf.d && id !== 'rot') this.buf.rec = id;
    }
    skipItem() {                       // drop what is left of the current item; the next track starts the next item
      if (this.buf && this.buf.first) return;   // already looking at the start of the next item
      this.buf = null; this.ti = this.tracks.length;
    }
    progress() { return { item: this.curItem, items: this.mix.items.length, step: this.pi, steps: this.plan.length, cycle: this.cycle }; }
    save() { return JSON.parse(JSON.stringify({ plan: this.plan, pi: this.pi, cycle: this.cycle, bags: this.bags, lastRot: this.lastRot })); }
    /* Back to a saved point just after an item started, with that item treated as fully played:
       the next track is the first track of the item after it. */
    load(st) {
      if (!st || !Array.isArray(st.plan)) return false;
      const c = JSON.parse(JSON.stringify(st));
      this.plan = c.plan; this.pi = c.pi | 0; this.cycle = c.cycle | 0; this.bags = c.bags || {}; this.lastRot = c.lastRot || '';
      this.tracks = []; this.ti = 0; this.buf = null; this.done = false;
      return true;
    }
    /* Picks up where a saved engine left off: the same item, at ayah a of surah s (with the same reciter). */
    restore(st, s, a, rec) {
      if (!st || !Array.isArray(st.plan) || st.plan.length !== this.plan.length || st.plan.some((i) => !(i >= 0 && i < this.mix.items.length))) return false;
      this.plan = st.plan.slice(); this.cycle = st.cycle | 0; this.pi = Math.min(this.plan.length, Math.max(1, st.pi | 0));
      if (st.bags && typeof st.bags === 'object') this.bags = st.bags;
      this.lastRot = st.lastRot || '';
      const idx = this.plan[this.pi - 1], it = this.mix.items[idx];
      this.curItem = this.lastItem = idx; this.done = false; this.buf = null;
      this.itemSt = this.save();
      if (it.k === 'ra' || it.k === 'rp' || it.k === 'rs') {   // a random pick can't be rebuilt: resume the exact passage
        const n = COUNT[s - 1] || 0;
        if (!(a >= 0 && a <= n)) return false;
        const b = it.k === 'ra' ? Math.max(a, 1) : it.k === 'rs' ? n : Math.min(n, Math.max(a, 1) + (it.n || 5) - 1);
        this.tracks = [];
        for (let x = Math.max(a, 1); x <= b; x++) this.tracks.push({ s, a: x, rec: rec || this.pickRec(it), item: idx, segEnd: b });
        if (a === 0) this.tracks.unshift({ s, a: 0, rec: rec || this.tracks[0].rec, item: idx });
        if (this.tracks.length) this.tracks[this.tracks.length - 1].last = true;
        this.ti = 0;
        return true;
      }
      this.tracks = this.expand(it, idx);
      if (rec && REC[rec] && !it.rec) for (const t of this.tracks) t.rec = rec;
      const at = this.tracks.findIndex((t) => t.s === s && t.a === a);
      this.ti = at >= 0 ? at : 0;
      return true;
    }
  }

  const api = { Engine, sources, span, itemLabel, mixSummary, cleanMix, cleanItem, scopeName, scopeRanges, scopeSurahs, juzRange, juzOf, globalNo, fromGlobal, COUNT, TOTAL, REC, ORDER_NAME };
  if (typeof module !== 'undefined') module.exports = api;
  else root.TL = api;
})(typeof window !== 'undefined' ? window : this);
