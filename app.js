/* Tilawa: Quran mix player. Plays the tracks the mix engine (engine.js) hands it, one ayah at a time,
   through a single <audio> element (the most reliable way to keep playing with the phone locked). */
{
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad3 = (n) => String(n).padStart(3, '0');
const arNum = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const { Engine, sources, span, itemLabel, mixSummary, cleanMix, cleanItem, scopeName, juzOf, COUNT, REC, ORDER_NAME } = TL;
const SAJ = new Set(SAJDA.map(([s, a]) => s + ':' + a));
const sName = (s) => SURAH[s - 1][0];

/* ---------- saved on this device ---------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem('tl.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tl.' + k, JSON.stringify(v)); } catch (e) {} },
};
const set = Object.assign({ rec: 'alafasy', lang: 'so', light: 'green', vol: 1, lite: false, basm: true, fs: 28, follow: true, click: true }, LS.get('set', {}));
if (!(REC[set.rec] || set.rec === 'rot')) set.rec = 'alafasy';
if (!['so', 'en', 'both', 'off'].includes(set.lang)) set.lang = 'so';
set.fs = clamp(+set.fs || 28, 18, 48); set.vol = clamp(+set.vol, 0, 1); if (isNaN(set.vol)) set.vol = 1;
set.light = set.light === 'amber' ? 'amber' : 'green'; set.lite = !!set.lite; set.basm = set.basm !== false; set.follow = set.follow !== false;
const saveSet = () => LS.set('set', set);

const STARTER = [
  { id: 'saffat-qaf', name: 'As-Saffat ⇄ Qaf', items: [{ k: 's', s: 37 }, { k: 's', s: 50 }], order: 'both', loop: true },
  { id: 'rand-ayah', name: 'Random ayah', items: [{ k: 'ra', sc: 'all' }], loop: true },
  { id: 'rand-passage', name: 'Random passage', items: [{ k: 'rp', sc: 'all', n: 5 }], loop: true },
  { id: 'rand-surah', name: 'Random surah', items: [{ k: 'rs', sc: 'all' }], loop: true },
  { id: 'amma', name: 'Juz Amma shuffle', items: [{ k: 'rs', sc: 'j:30' }], loop: true },
  { id: 'kursi', name: 'Ayat al-Kursi + end of Al-Baqarah', items: [{ k: 'r', s: 2, a: 255, b: 255 }, { k: 'r', s: 2, a: 285, b: 286 }] },
  { id: 'mulk-sajdah', name: 'Al-Mulk · As-Sajdah', items: [{ k: 's', s: 67 }, { k: 's', s: 32 }] },
  { id: 'yasin-rahman', name: "Ya-Sin · Ar-Rahman · Al-Waqi'ah", items: [{ k: 's', s: 36 }, { k: 's', s: 55 }, { k: 's', s: 56 }] },
  { id: 'kahf', name: 'Al-Kahf', items: [{ k: 's', s: 18 }] },
  { id: 'quls', name: 'Al-Ikhlas · Al-Falaq · An-Nas', items: [{ k: 's', s: 112 }, { k: 's', s: 113 }, { k: 's', s: 114 }] },
  /* Ruqyah (ilaj): the ayahs and surahs commonly recited for ruqyah */
  { id: 'ruqyah-short', name: 'Ruqyah (short)', loop: true, items: [{ k: 's', s: 1 }, { k: 'r', s: 2, a: 255, b: 255 }, { k: 'r', s: 2, a: 285, b: 286 }, { k: 's', s: 112 }, { k: 's', s: 113 }, { k: 's', s: 114 }] },
  { id: 'ruqyah', name: 'Ruqyah (ilaj)', loop: true, items: RUQYAH_PARTS.filter((p) => p[0].k !== 'd').map((p) => p[0]) },   // the RUQYAH key's ayahs, without the duas
  /* Muslim 780: the devil flees from a house in which Al-Baqarah is recited; Muslim 804: the magicians cannot withstand it */
  { id: 'baqarah-home', name: 'Al-Baqarah for the home', items: [{ k: 's', s: 2 }] },
];
const FIRST_STARTERS = ['saffat-qaf', 'rand-ayah', 'rand-passage', 'rand-surah', 'amma', 'kursi', 'mulk-sajdah', 'yasin-rahman', 'kahf', 'quls'];
let idSeq = 0;
const newId = () => 'm' + Date.now().toString(36) + (idSeq++).toString(36) + Math.floor(Math.random() * 1e4).toString(36);
const stored = LS.get('mixes', null);
let mixes = (Array.isArray(stored) ? stored : STARTER).map(cleanMix).filter((m) => m && m.items.length);
{ const seen = new Set(); for (const m of mixes) { while (seen.has(m.id)) m.id = newId(); seen.add(m.id); } }   // two mixes must never share an id
const saveMixes = () => LS.set('mixes', mixes);
{ // starter mixes added in later versions reach people who already have mixes, once (a deleted one stays deleted)
  const given = new Set(LS.get('starters', Array.isArray(stored) ? FIRST_STARTERS : []));
  let added = false;
  for (const m of STARTER) if (!given.has(m.id)) { given.add(m.id); if (!mixes.some((x) => x.id === m.id)) { mixes.push(cleanMix(m)); added = true; } }
  LS.set('starters', [...given]);
  /* Ruqyah (ilaj) was rebuilt from the hadith sources (Dec 2026): a copy that still holds the old ayahs, unedited, gets the new ones */
  const OLD_RUQYAH = [
    { k: 's', s: 1 }, { k: 'r', s: 2, a: 1, b: 5 }, { k: 'r', s: 2, a: 102, b: 102 }, { k: 'r', s: 2, a: 163, b: 164 }, { k: 'r', s: 2, a: 255, b: 257 },
    { k: 'r', s: 2, a: 284, b: 286 }, { k: 'r', s: 3, a: 18, b: 19 }, { k: 'r', s: 7, a: 54, b: 56 }, { k: 'r', s: 7, a: 117, b: 122 },
    { k: 'r', s: 10, a: 81, b: 82 }, { k: 'r', s: 20, a: 69, b: 69 }, { k: 'r', s: 23, a: 115, b: 118 }, { k: 'r', s: 37, a: 1, b: 10 },
    { k: 'r', s: 46, a: 29, b: 32 }, { k: 'r', s: 55, a: 33, b: 36 }, { k: 'r', s: 59, a: 21, b: 24 }, { k: 'r', s: 72, a: 1, b: 9 },
    { k: 's', s: 109 }, { k: 's', s: 112 }, { k: 's', s: 113 }, { k: 's', s: 114 }];
  const rq = mixes.find((x) => x.id === 'ruqyah'), oldRq = cleanMix({ id: 'ruqyah', name: 'x', items: OLD_RUQYAH });
  if (rq && oldRq && JSON.stringify(rq.items) === JSON.stringify(oldRq.items)) { rq.items = cleanMix(STARTER.find((x) => x.id === 'ruqyah')).items; added = true; }
  if (added) saveMixes();
}

/* ---------- player ----------
   One <audio> element plays everything, always with loop on, so a file never reaches a natural end:
   on iPhone a natural end closes the page's audio session, and with the screen locked nothing can
   start again. When the file loops back to its start, the next one goes in at once.
   Upcoming ayahs are downloaded ahead and joined into one continuous MP3 (a "chunk"), so inside a chunk
   there is no gap at all, and Next / Prev only move the play position. Where a server doesn't allow
   downloading ahead, that ayah streams straight from its address instead (a "direct" chunk). */
const au = $('#au');
au.loop = true;
const TEST = /[?&]test=1\b/.test(location.search), LOG = [];   // the automated tests read LOG
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const S = { mix: null, eng: null, hist: [], hi: -1, cur: null, preview: null, want: false, ended: false, err: false, fails: 0,
  status: 'Ready', sleep: 0, sleepAt: 0, ch: null, next: null, lastT: 0, selfSeekAt: 0, swapping: false, seekTo: 0, resumeIdx: null };
let wd = 0;
const last = LS.get('last', null);
if (last && last.mix) {
  if (last.d && DUAS[last.d]) S.preview = { d: last.d, s: 0, a: 0, rec: '', item: 0, name: String(last.mix.name || '') };
  else if (SURAH[last.s - 1]) S.preview = { s: last.s, a: clamp(last.a | 0, 0, COUNT[last.s - 1]), rec: REC[last.rec] ? last.rec : set.rec, name: String(last.mix.name || '') };
}
function audioSession() {                // tell iOS this is real playback, so it isn't silenced when the screen locks
  try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}
}

/* the play list: tracks the engine has handed out, oldest first; S.hi is the one playing */
function materialize(i) {
  while (S.hist.length <= i) {
    const t = S.eng && S.eng.next();
    if (!t) return false;
    t.st = S.eng.itemSt;
    S.hist.push(t);
  }
  return true;
}
function trimHist() {                    // keep the list short on very long listening sessions
  if (S.hi < 700) return;
  const n = 400;
  S.hist.splice(0, n); S.hi -= n;
  if (S.ch) { S.ch.start -= n; S.ch.end -= n; }
  if (S.next) { S.next.start -= n; if (S.next.chunk) { S.next.chunk.start -= n; S.next.chunk.end -= n; } }
  if (S.resumeIdx != null) S.resumeIdx -= n;
}

/* downloading ahead */
const BYTES = new Map(), hostOk = {};
let bytesSize = 0;
const hostOf = (u) => { try { return new URL(u, location.href).host; } catch (e) { return ''; } };
async function bytesOf(t) {
  const all = sources(t, set.lite);
  const order = all.filter((u) => hostOk[hostOf(u)] === true).concat(all.filter((u) => hostOk[hostOf(u)] === undefined));
  for (const u of order) {
    const hit = BYTES.get(u);
    if (hit) { BYTES.delete(u); BYTES.set(u, hit); return hit; }
    const host = hostOf(u);
    let r;
    try { r = await fetch(u, { mode: 'cors', credentials: 'omit' }); }
    catch (e) { if (navigator.onLine !== false) hostOk[host] = false; continue; }   // this server doesn't allow it: stream from it instead
    if (!r.ok) continue;
    hostOk[host] = true;
    let p = null;
    try { p = MP3.parse(new Uint8Array(await r.arrayBuffer())); } catch (e) {}
    if (!p) continue;
    p.key += '|' + u.slice(0, u.lastIndexOf('/'));
    BYTES.set(u, p); bytesSize += p.data.length;
    for (const [k, v] of BYTES) { if (bytesSize <= 40e6) break; BYTES.delete(k); bytesSize -= v.data.length; }
    return p;
  }
  return null;
}
async function pool(list, n, fn) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}
/* Reciters who come as one MP3 per surah (whole.js). The ayahs of an item that follow one another in the same surah
   are one unbroken piece of his recording: wholeRun() finds how far it goes. Downloading ahead takes just that piece
   of the file, by byte range; where that isn't possible the surah streams from its address between two times (a
   "window" chunk: ch.win, with its marks counted from the start of the file). */
const isWhole = (t) => !!t && !t.d && !!(REC[t.rec] && REC[t.rec].whole);
function wholeRun(start, maxBytes) {
  const t = S.hist[start];
  let end = start;
  for (let i = start + 1; ; i++) {
    if (!materialize(i)) break;
    const n = S.hist[i];
    if (n.first || n.d || n.rec !== t.rec || n.s !== t.s || n.a !== S.hist[i - 1].a + 1) break;
    if (maxBytes) { const x = span(t.rec, t.s, t.a, n.a); if (x.until - x.from > maxBytes) break; }
    end = i;
  }
  return { end, sp: span(t.rec, t.s, t.a, S.hist[end].a) };
}
async function sliceOf(sp) {             // the bytes from..until of a surah file, as clean MP3 frames
  const key = sp.url + '#' + sp.from + '-' + sp.until, hit = BYTES.get(key), host = hostOf(sp.url);
  if (hit) { BYTES.delete(key); BYTES.set(key, hit); return hit; }
  if (hostOk[host] === false) return null;
  let r;
  try { r = await fetch(sp.url, { mode: 'cors', credentials: 'omit', headers: { Range: `bytes=${sp.from}-${sp.until}` } }); }
  catch (e) { if (navigator.onLine !== false) hostOk[host] = false; return null; }   // not allowed here (iPhones before iOS 16): stream instead
  const size = +(/\/(\d+)$/.exec(r.headers.get('content-range') || '') || [])[1];
  if (r.status !== 206 || (size && size !== sp.size)) {      // no pieces, or the file was replaced and the byte positions no longer hold
    hostOk[host] = false; try { r.body.cancel(); } catch (e) {}
    return null;
  }
  let p = null;
  try { const b = new Uint8Array(await r.arrayBuffer()); p = MP3.parse(b); if (p) p.off = p.data.byteOffset - b.byteOffset; } catch (e) {}
  if (!p) return null;
  hostOk[host] = true;
  p.data = p.data.slice();
  BYTES.set(key, p); bytesSize += p.data.length;
  for (const [k, v] of BYTES) { if (bytesSize <= 40e6) break; BYTES.delete(k); bytesSize -= v.data.length; }
  return p;
}
async function wholeChunk(start) {
  const { end, sp } = wholeRun(start, set.lite ? 3e6 : 8e6), p = await sliceOf(sp);
  if (!p) return null;
  const zero = (sp.from + p.off - sp.head) / sp.bpm / 1000;    // where in the surah this piece begins
  return { start, end, marks: sp.marks.map((m, i) => (i ? Math.max(0, m - zero) : 0)), dur: p.dur, blob: true, url: URL.createObjectURL(new Blob([p.data], { type: 'audio/mpeg' })) };
}
async function buildChunk(start) {
  if (!materialize(start)) return null;
  if (isWhole(S.hist[start])) return wholeChunk(start);
  const list = [], max = set.lite ? 12 : 30;
  for (let i = start; i < start + max; i++) {
    if (!materialize(i)) break;
    const t = S.hist[i];
    if (i > start && (t.first || isWhole(t))) break;     // one item per chunk, so a live order change never cuts through a chunk
    list.push(t);
    if (t.last) break;
  }
  if (!list.length) return null;
  const parts = await pool(list, 4, bytesOf), use = [];
  let size = 0;
  for (const p of parts) { if (!p || (use.length && p.key !== use[0].key) || size > 8e6) break; use.push(p); size += p.data.length; }
  if (!use.length) return null;
  const marks = [];
  let at = 0;
  for (const p of use) { marks.push(at); at += p.dur; }
  return { start, end: start + use.length - 1, marks, dur: at, blob: true, url: URL.createObjectURL(new Blob(use.map((p) => p.data), { type: 'audio/mpeg' })) };
}
function directChunk(i) {
  if (isWhole(S.hist[i])) {
    const { end, sp } = wholeRun(i, 0);
    return { start: i, end, marks: sp.marks, to: sp.to, dur: 0, blob: false, win: true, tries: 0, urls: [sp.url], src: 0, url: sp.url };
  }
  const urls = sources(S.hist[i], set.lite);
  return { start: i, end: i, marks: [0], dur: 0, blob: false, urls, src: 0, url: urls[0] };
}
function dropNext() { if (S.next && S.next.chunk) URL.revokeObjectURL(S.next.chunk.url); S.next = null; }
function prepareNext() {
  const ch = S.ch;
  if (!ch) return;
  const start = ch.end + 1;
  if (S.next && S.next.start === start) return;
  dropNext();
  if (!materialize(start)) return;
  const rec = { start, chunk: null };
  S.next = rec;
  buildChunk(start).then((c) => {
    if (S.next !== rec) { if (c) URL.revokeObjectURL(c.url); return; }
    rec.chunk = c;
    if (!c) warm(start);
  }).catch(() => {});
}
let pre = null;
function warm(i) {                       // can't download ahead: at least let the browser cache it (not on iPhone, which ignores it)
  if (IOS || !S.hist[i] || isWhole(S.hist[i])) return;
  pre = pre || Object.assign(new Audio(), { preload: 'auto', muted: true });
  const u = sources(S.hist[i], set.lite)[0];
  if (pre.getAttribute('src') !== u) { pre.src = u; try { pre.load(); } catch (e) {} }
}

/* playing */
const markAt = (ch, t) => { let k = 0; while (k + 1 < ch.marks.length && ch.marks[k + 1] <= t + 0.05) k++; return k; };
function seekTo(t) { S.selfSeekAt = performance.now(); S.lastT = t; try { au.currentTime = t; } catch (e) {} }
const many = (ch) => !!ch && (ch.blob || !!ch.win);    // several ayahs in one source: Next and Prev only move the play position
function playChunk(ch, at = ch.win ? ch.marks[0] : 0) {
  const old = S.ch;
  if (TEST) LOG.push(ch.blob ? `src:blob:${ch.end - ch.start + 1}` : ch.win ? `src:win:${ch.end - ch.start + 1}` : 'src:direct');
  S.ch = ch; S.lastT = at; S.swapping = true; S.err = false; S.seekTo = at;
  clearTimeout(wd); clearTimeout(winT);
  au.loop = true;
  au.src = ch.url;
  au.volume = set.vol;
  if (at > 0) seekTo(at);
  if (old && old.blob && old !== ch && old.url !== ch.url) setTimeout(() => URL.revokeObjectURL(old.url), 3000);
  setTrack(ch.start + markAt(ch, at));
  if (S.want) { setStatus('Loading'); playAu(); }
  wd = setTimeout(stuck, 15000);
  prepareNext();
}
function playAu() {
  const p = au.play();
  if (p && p.catch) p.catch((e) => {
    if (e && e.name === 'NotAllowedError') { S.want = false; S.swapping = false; setStatus('Tap play'); nudge(true); ui(); }
  });
}
function saveLast() { const t = S.cur; if (S.mix && t) LS.set('last', { mix: S.mix, st: t.st, s: t.s, a: t.a, d: t.d || 0, rec: t.rec }); }
const endOfSurah = (t) => !!t && !t.d && t.a > 0 && t.a === t.segEnd;
function setTrack(i) {
  if (i === S.hi && S.cur === S.hist[i]) return;
  S.hi = i; S.cur = S.hist[i];
  const t = S.cur;
  if (TEST) LOG.push(t.d ? 'd' + t.d : t.s + ':' + t.a);
  saveLast();
  ui(); renderAyah(); markRead(true); mediaMeta();
  trimHist();
}
function syncTrack() {                   // which ayah of the chunk is playing now
  const ch = S.ch;
  if (!many(ch) || S.swapping) return;
  const i = ch.start + markAt(ch, au.currentTime);
  if (i === S.hi) return;
  if (i === S.hi + 1 && S.sleep === 's' && endOfSurah(S.cur)) {
    S.sleep = 0; S.want = false; au.pause(); seekTo(ch.marks[i - ch.start]);
    setTrack(i); setStatus('Sleep: end of surah'); ui(); return;
  }
  setTrack(i);
}
function onWrap() {                      // the file looped back to its start: put the next one in
  const ch = S.ch;
  if (!ch || S.swapping) return;
  const n = ch.end + 1;
  if (S.sleep === 's' && endOfSurah(S.hist[ch.end])) {
    S.sleep = 0; S.want = false; au.pause(); S.resumeIdx = n; setStatus('Sleep: end of surah'); ui(); return;
  }
  if (!S.want) return;
  if (!materialize(n)) { finish(); return; }
  if (S.next && S.next.start === n && S.next.chunk) { const c = S.next.chunk; S.next = null; playChunk(c); return; }
  playChunk(directChunk(n));             // not downloaded yet: stream it, so the sound never stops
}
let winT = 0;
function winCheck(t) {                   // a window onto a surah file ends in the pause before the next ayah: go on from there
  const ch = S.ch;
  if (!ch || !ch.win || ch.to === Infinity || S.swapping || !S.want) return false;
  clearTimeout(winT);
  const left = ch.to - t;
  if (left <= 0.03) { onWrap(); return true; }
  if (left < 0.7) winT = setTimeout(() => { if (S.ch === ch && S.want && !S.swapping && au.currentTime >= ch.to - 0.1) onWrap(); }, left * 1000);
  return false;
}
function jumpTo(i) {                     // a move the listener asked for (Next, Prev, Skip, tap)
  if (!materialize(i)) { finish(); return; }
  S.resumeIdx = null;
  const ch = S.ch;
  if (many(ch) && i >= ch.start && i <= ch.end && au.getAttribute('src') === ch.url && !S.err) {
    seekTo(ch.marks[i - ch.start]); setTrack(i);
    if (S.want && au.paused) playAu();
    return;
  }
  const n = S.next;
  if (n && n.chunk && i >= n.chunk.start && i <= n.chunk.end) { S.next = null; playChunk(n.chunk, n.chunk.marks[i - n.chunk.start]); return; }
  dropNext();
  playChunk(directChunk(i));
}
function onErr() {
  const ch = S.ch;
  clearTimeout(wd);
  if (!ch || !au.getAttribute('src')) return;
  if (ch.blob) { playChunk(directChunk(S.hi)); return; }
  if (ch.win && ch.tries < 2) {          // the line dropped in the middle of a surah: pick up where it stopped
    const at = Math.max(S.lastT, ch.marks[0]);
    ch.tries++; ch.errAt = at; S.swapping = true; S.seekTo = at; au.src = ch.url; seekTo(at);
    if (S.want) playAu();
    setStatus('Reconnecting'); wd = setTimeout(stuck, 15000);
    return;
  }
  if (ch.src < ch.urls.length - 1) {
    ch.src++; ch.url = ch.urls[ch.src];
    S.swapping = true; au.src = ch.url;
    if (S.want) playAu();
    setStatus('Trying another source'); wd = setTimeout(stuck, 15000);
    return;
  }
  S.fails++;
  if (S.fails >= 4 || (ch.win && navigator.onLine === false)) {
    S.want = false; S.err = true; S.swapping = false; au.pause(); setStatus('No connection'); ui();
    toast("Can't reach the recitation server. Check your connection, then press play.");
    return;
  }
  toast(`${ch.win ? sName(S.cur.s) : trackName(S.cur)} didn't load: skipped`);
  if (!materialize(ch.end + 1)) { finish(); return; }
  playChunk(directChunk(ch.end + 1));
}
function stuck() { if (S.want && au.readyState < 2) onErr(); }

function startMix(mix, resume) {
  audioSession();
  mix = cleanMix(mix);
  if (!mix || !mix.items.length) { toast('This mix is empty'); return; }
  dropNext();
  S.mix = mix; S.eng = new Engine(mix, engOpts()); S.hist = []; S.hi = -1; S.cur = null; S.ch = null;
  S.ended = false; S.err = false; S.fails = 0; S.preview = null; S.resumeIdx = null;
  if (resume) S.eng.restore(resume.st, resume.s, resume.a, resume.rec);
  if (!materialize(0)) { toast('This mix is empty'); return; }
  S.want = true; nudge(false);
  playChunk(directChunk(0));
  renderPresets(); if (curView === 'vMix') renderMixes();
  countPlay(mix, resume);
}
const engOpts = () => ({ basmala: set.basm, rec: () => set.rec });
function resumeLast() {
  if (!last || !last.mix) return false;
  const m = cleanMix(last.mix);
  if (!m || !m.items.length) return false;
  const saved = m.id === RUQYAH.id ? RUQYAH : mixes.find((x) => x.id === m.id);
  startMix(saved || m, { st: last.st, s: last.s, a: last.a, rec: last.rec });
  return true;
}
function nextAyah() { if (!S.eng) { toggle(); return; } S.want = true; jumpTo(S.hi + 1); ui(); }
function back() {
  if (!S.cur) return;
  const ch = S.ch, from = many(ch) ? ch.marks[S.hi - ch.start] : 0;
  if (au.currentTime - from > 3 || S.hi <= 0) { seekTo(from); if (!S.want) toggle(); return; }
  S.want = true; jumpTo(S.hi - 1); ui();
}
function skip() {
  if (!S.eng) { toggle(); return; }
  let k = S.hist.findIndex((t, i) => i > S.hi && t.first);
  if (k < 0) { S.eng.skipItem(); k = S.hist.length; if (!materialize(k)) { finish(); return; } }
  S.want = true; jumpTo(k); ui();
}
function finish() {
  S.want = false; S.ended = true; au.pause(); clearTimeout(wd); dropNext();
  setStatus('Finished'); toast(`${S.mix ? S.mix.name : 'Mix'}: finished`); ui();
}
function pause() { S.want = false; au.pause(); setStatus('Paused'); ui(); }
function toggle() {
  audioSession();
  if (S.want) { pause(); return; }
  nudge(false);
  if (!S.eng) { if (!resumeLast()) startMix(mixes[0] || STARTER[0]); return; }
  if (S.ended) { startMix(S.mix); return; }
  S.want = true;
  if (S.resumeIdx != null) { jumpTo(S.resumeIdx); ui(); return; }
  if (S.err || !S.ch || !au.getAttribute('src')) { S.err = false; S.fails = 0; dropNext(); playChunk(directChunk(Math.max(0, S.hi))); ui(); return; }
  playAu(); ui();
}
au.addEventListener('loadedmetadata', () => { if (S.seekTo > 0) { const t = S.seekTo; S.seekTo = 0; if (Math.abs(au.currentTime - t) > 0.1) seekTo(t); } });
au.addEventListener('playing', () => { S.swapping = false; S.fails = 0; clearTimeout(wd); setStatus('Playing'); registerSession(); ui(); });
au.addEventListener('waiting', () => { if (S.want) setStatus('Loading'); });
au.addEventListener('error', onErr);
au.addEventListener('seeking', () => {
  if (performance.now() - S.selfSeekAt < 600) return;
  if (S.ch && S.lastT > 0.3 && au.currentTime < 0.3) onWrap();
});
au.addEventListener('timeupdate', () => {
  const t = au.currentTime;
  if (S.ch && !S.swapping && S.lastT > 0.3 && t + 0.5 < S.lastT && performance.now() - S.selfSeekAt > 600) { onWrap(); return; }
  S.lastT = t;
  if (winCheck(t)) return;
  if (S.ch && S.ch.tries && !S.swapping && t > S.ch.errAt + 10) S.ch.tries = 0;   // playing well again
  syncTrack(); sleepCheck();
});
au.addEventListener('ended', onWrap);    // only if a browser ignores loop
au.addEventListener('pause', () => {     // paused by the phone (a call, another app, headphones out)
  if (!S.want || S.swapping || au.ended) return;
  S.want = false; setStatus('Paused'); ui();
});

/* ---------- sleep timer ---------- */
const SLEEPS = [0, 15, 30, 60, 90, 's'];
function sleepCheck() {
  if (S.sleepAt && Date.now() >= S.sleepAt) { S.sleep = 0; S.sleepAt = 0; if (S.want) pause(); setStatus('Sleep: stopped'); toast('Sleep timer: stopped'); ui(); }
}
setInterval(() => { sleepCheck(); if (S.sleepAt) lcdInfo(); }, 15000);
function sleepText() {
  if (S.sleep === 's') return 'Sleep: end of surah';
  if (S.sleepAt) return 'Sleep ' + Math.max(1, Math.ceil((S.sleepAt - Date.now()) / 60000)) + 'm';
  return '';
}

/* ---------- surah text (Arabic + translations), one file per surah ---------- */
const TXT = new Map();
function text(s) {
  if (TXT.has(s)) return TXT.get(s);
  const p = fetch(`data/text/${pad3(s)}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(() => { TXT.delete(s); return null; });
  TXT.set(s, p);
  return p;
}
function trHtml(d, i) {
  if (!d) return '';
  const out = [];
  if (set.lang === 'so' || set.lang === 'both') out.push(`<p class="tr" lang="so">${esc(d.so[i])}</p>`);
  if (set.lang === 'en' || set.lang === 'both') out.push(`<p class="tr" lang="en">${esc(d.en[i])}</p>`);
  return out.join('');
}
const trackName = (t) => (t.d ? `Dua · ${DUAS[t.d].t}` : t.a ? `${sName(t.s)} ${t.s}:${t.a}` : `${sName(t.s)} · Basmala`);
const isRuqyah = () => !!S.mix && S.mix.id === RUQYAH.id;
function ruqyahNote(t) {                 // why this part is in the Ruqyah, and where that comes from
  if (!isRuqyah() || t.d || !RUQYAH_PARTS[t.item]) return '';
  const [, kind, why, ref, rep] = RUQYAH_PARTS[t.item];
  if (rep) return `<p class="ref">From the Sunnah · Al-Ikhlas, Al-Falaq and An-Nas: ${rep === 2 ? 'second' : 'third'} time of three (al-Bukhari 5017; at-Tirmidhi 3575)</p>`;
  const head = { Sunnah: 'From the Sunnah', Narration: 'From the hadith of Abu Layla (weak chain)', Scholars: 'Recited by scholars in ruqyah' }[kind] || '';
  return `<p class="ref">${head}${why ? ' · ' + esc(why) : ''}${ref ? ' (' + esc(ref) + ')' : ''}</p>`;
}
async function renderAyah() {
  const t = S.cur || S.preview, boxes = [$('#mushaf'), $('#mushaf2')];
  if (!t) { boxes.forEach((b) => (b.innerHTML = '<p class="empty-hint">Tap a preset below, or press play.</p>')); return; }
  if (t.d) {
    const du = DUAS[t.d], nDua = RUQYAH_PARTS.filter((x) => x[0].k === 'd'), at = nDua.findIndex((x) => x[0].d === t.d) + 1;
    const html = `<div class="mhead"><span>Ruqyah · Dua ${at || ''}${at ? ' of ' + nDua.length : ''}</span><b>${esc(du.ref)}</b></div>`
      + `<p class="ar dua" lang="ar">${esc(du.ar)}</p>${set.lang === 'off' ? '' : `<p class="tr" lang="en">${esc(du.en)}</p>`}<p class="ref">${esc(du.n)}</p>`;
    boxes.forEach((b) => { b.innerHTML = html; b.scrollTop = 0; });
    return;
  }
  const [d, f] = await Promise.all([text(t.s), t.a === 0 ? text(1) : null]);
  if ((S.cur || S.preview) !== t) return;
  const head = `<div class="mhead"><span>${esc(sName(t.s))} ${t.a ? t.s + ':' + t.a : '· Basmala'}</span><b>${SAJ.has(t.s + ':' + t.a) ? '۩ Sajdah' : ''}</b></div>`;
  let body;
  if (t.a === 0) body = `<p class="ar" lang="ar">${esc(BASMALA)}</p>${trHtml(f, 0)}`;
  else if (d) body = `<p class="ar" lang="ar">${esc(d.ar[t.a - 1])} <span class="n">۝${arNum(t.a)}</span></p>${trHtml(d, t.a - 1)}`;
  else body = '<p class="empty-hint">The text needs a connection the first time a surah is opened.</p>';
  boxes.forEach((b) => { b.innerHTML = head + body + ruqyahNote(t); b.scrollTop = 0; });   // a long ayah scrolls inside its window: start each one at the top
}

/* ---------- LCD ---------- */
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcfgd', '-': 'g', ' ': '', d: 'bcdeg', U: 'bcdef', A: 'abcefg' };
{
  const dg = '<div class="dg">' + ['a', 'g', 'd'].map((k) => `<i class="sg sh s-${k}" data-k="${k}"></i>`).join('') + ['f', 'b', 'e', 'c'].map((k) => `<i class="sg sv s-${k}" data-k="${k}"></i>`).join('') + '</div>';
  $('#digits').innerHTML = dg + dg + dg + '<div class="colon"><b></b><b></b></div>' + dg + dg + dg;
}
const DG = $$('#digits .dg');
function digits(str) {
  [...str].forEach((ch, i) => { const on = SEG[ch] || ''; DG[i].querySelectorAll('.sg').forEach((x) => x.classList.toggle('on', on.includes(x.dataset.k))); });
}
const dial = $('#dial'), needle = $('#needle');
function drawDial() {
  const W = dial.clientWidth, H = dial.clientHeight;
  if (!W) return;
  const t = S.cur || S.preview, n = t ? (t.d ? Math.max(2, S.mix ? S.mix.items.length : 2) : COUNT[t.s - 1]) : 114, pad = 10, span = W - 2 * pad;
  const x = (k) => pad + (n > 1 ? ((k - 1) / (n - 1)) * span : span / 2);
  const major = [1, 2, 5, 10, 20, 25, 50, 100].find((st) => n / st <= W / 46) || 100;
  const minor = [1, 2, 5, 10, 20, 50].find((st) => n / st <= W / 6) || 50;
  let svg = '';
  for (let k = minor; k <= n; k += minor) if (k % major) svg += `<line x1="${x(k)}" y1="3" x2="${x(k)}" y2="9" stroke="currentColor" stroke-width="1" opacity=".55"/>`;
  const labels = [1];
  for (let k = major; k <= n; k += major) labels.push(k);
  if (labels[labels.length - 1] !== n && x(n) - x(labels[labels.length - 1]) > 26) labels.push(n);
  for (const k of labels) svg += `<line x1="${x(k)}" y1="3" x2="${x(k)}" y2="14" stroke="currentColor" stroke-width="1.6"/><text x="${x(k)}" y="${H - 3}" font-size="10" text-anchor="middle" fill="currentColor" font-family="Share Tech Mono, monospace">${k}</text>`;
  dial.innerHTML = svg;
  needle.style.left = (t ? x(t.d ? (t.item | 0) + 1 : Math.max(1, t.a)) : x(1)) + 'px';
  needle.classList.toggle('lost', !S.cur);
}
new ResizeObserver(drawDial).observe(dial);
let mqText = '';
function marquee(txt) {
  if (txt === mqText) return;
  mqText = txt;
  const mq = $('#mq'), el = $('#lName');
  el.classList.remove('run'); el.textContent = txt;
  if (el.scrollWidth > mq.clientWidth + 2) {
    el.textContent = `${txt} · ${txt} · `;
    el.style.setProperty('--mqt', Math.max(10, txt.length * 0.32) + 's');
    el.classList.add('run');
  }
}
const ORDER_SHORT = { fwd: 'In order', rev: 'Vice versa', both: 'Both ways', shuf: 'Shuffle' };
function setStatus(s) { S.status = s; const el = $('#lStatT'); if (el) el.textContent = s; $('#lStat').classList.toggle('on', s === 'Playing'); lcdInfo(); dock(); }
function lcdInfo() {
  const n = S.mix ? S.mix.items.length : 0, sl = sleepText();
  $('#lInfo').textContent = [S.cur && n > 1 ? `Item ${(S.cur.item | 0) + 1}/${n}` : '', sl].filter(Boolean).join(' · ');
  $('#sleepLbl').textContent = S.sleep === 's' ? 'Surah' : S.sleep ? S.sleep + 'm' : 'Sleep';
}
const presetNo = (m) => { const i = m ? mixes.findIndex((x) => x.id === m.id) : -1; return i >= 0 && i < 8 ? `P${i + 1} ` : ''; };
function ui() {
  const t = S.cur || S.preview, m = S.mix;
  $('#lcd').classList.toggle('idle', !S.want);
  $('#lamp').classList.toggle('on', S.want);
  $('#lMix').textContent = m ? presetNo(m) + m.name : S.preview ? 'Resume ' + S.preview.name : 'No mix';
  if (t && t.d) {
    marquee(`Ruqyah · ${DUAS[t.d].t}`);
    $('#lRec').textContent = 'Hisn al-Muslim recording';
    digits('dUA' + pad3(t.d)); $('#lOf').textContent = 'Dua'; $('#lJuz').textContent = 'Ruqyah';
  } else if (t) {
    const sr = SURAH[t.s - 1];
    marquee(S.cur ? `${sr[0]} · ${sr[2]}` : `Press play to carry on · ${sr[0]} ${t.s}:${t.a || 1}`);
    const r = REC[t.rec] || REC[set.rec] || REC.alafasy;
    $('#lRec').textContent = r.name + (r.style !== 'Murattal' ? ' · ' + r.style : '');
    digits(pad3(t.s) + (t.a ? pad3(t.a) : '---'));
    $('#lOf').textContent = t.a ? `of ${COUNT[t.s - 1]}` : 'Basmala';
    $('#lJuz').textContent = 'Juz ' + juzOf(t.s, Math.max(1, t.a));
  } else {
    marquee('Quran mix player · tap a preset or press play');
    const d = REC[set.rec];
    $('#lRec').textContent = d ? d.name : 'A different reciter each time';
    digits('------'); $('#lOf').textContent = 'Surah : Ayah'; $('#lJuz').textContent = '';
  }
  $('#lMode').textContent = m ? [m.items.length > 1 ? ORDER_SHORT[m.order] : '', m.loop ? 'Loop' : ''].filter(Boolean).join(' · ') : '';
  const playing = S.want;
  $$('.js-play').forEach((b) => {
    b.innerHTML = playing
      ? '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z" fill="currentColor"/></svg>'
      : '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>';
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  });
  $('#playLbl').textContent = playing ? 'Pause' : 'Play';
  const ord = m ? m.order : 'fwd';
  $('#orderLbl').textContent = { fwd: 'Order', rev: 'Reverse', both: 'Both', shuf: 'Shuffle' }[ord];
  $('#order').setAttribute('aria-label', 'Order: ' + ORDER_SHORT[ord]);
  $('#order').classList.toggle('lit', !!m && ord !== 'fwd');
  $('#kLoop').classList.toggle('lit', !!(m && m.loop));
  $('#kLoop').setAttribute('aria-pressed', String(!!(m && m.loop)));
  $('#kLoop').setAttribute('aria-label', 'Loop: ' + (m && m.loop ? 'on' : 'off'));
  $('#langTx').textContent = { so: 'SO', en: 'EN', both: 'S+E', off: 'AR' }[set.lang];
  $('#kLang').setAttribute('aria-label', $('#langTx').textContent + ' Text: translation ' + { so: 'in Somali', en: 'in English', both: 'in Somali and English', off: 'off, Arabic only' }[set.lang]);
  $('#kSleep').classList.toggle('lit', !!S.sleep);
  $('#kSleep').setAttribute('aria-label', 'Sleep timer: ' + (sleepText() || 'off'));
  $('#lStatT').textContent = S.status;
  lcdInfo(); drawDial(); dock();
  $$('#presets .pre').forEach((b) => b.classList.toggle('cur', !!m && mixes[+b.dataset.i] && mixes[+b.dataset.i].id === m.id));
  showCurPreset();
  $('#kRuq').classList.toggle('lit', isRuqyah());
  $('#kRuq').setAttribute('aria-pressed', String(isRuqyah() && S.want));
  syncSession();
}
function dock() {
  const t = S.cur || S.preview;
  $('#dock').hidden = curView === 'vPlay' || !t;
  if (!t) return;
  $('#dName').textContent = trackName(t);
  const r = REC[t.rec];
  $('#dSub').textContent = [t.d ? 'Ruqyah' : r ? r.name : '', S.status].filter(Boolean).join(' · ');
}
function nudge(on) { $$('.js-play').forEach((b) => b.classList.toggle('nudge', on)); }

/* ---------- lock screen and headset controls ---------- */
function mediaMeta() {
  if (!('mediaSession' in navigator) || !S.cur) return;
  const t = S.cur, r = REC[t.rec];
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: trackName(t), artist: t.d ? 'Hisn al-Muslim' : r ? r.name : 'Tilawa', album: 'Tilawa · ' + (S.mix ? S.mix.name : ''),
      artwork: [{ src: new URL('icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }],
    });
  } catch (e) {}
}
function registerSession() {             // again on every start: iPhone only keeps the handlers of the element that is "now playing"
  if (!('mediaSession' in navigator)) return;
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) {} };
  h('play', () => { if (!S.want) toggle(); });
  h('pause', () => { if (S.want) pause(); });
  h('stop', () => { if (S.want) pause(); });
  h('nexttrack', nextAyah);
  h('previoustrack', back);
  h('seekbackward', null); h('seekforward', null); h('seekto', null);   // so the lock screen shows previous / next, not 10-second jumps
}
registerSession();
const syncSession = () => { try { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = S.want ? 'playing' : 'paused'; } catch (e) {} };

/* ---------- presets and the keys ---------- */
let shownPre = -1;
function showCurPreset() {                 // on a phone the presets are one swipeable row: slide the playing one into view
  const strip = $('#presets'), b = strip.querySelector('.pre.cur'), i = b ? +b.dataset.i : -1;
  if (i === shownPre) return;
  shownPre = i;
  if (!b || strip.scrollWidth <= strip.clientWidth + 1) return;
  const pad = parseFloat(getComputedStyle(strip).paddingLeft) || 0, l = b.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft, r = l + b.offsetWidth;
  if (l < strip.scrollLeft + pad || r > strip.scrollLeft + strip.clientWidth - pad) strip.scrollTo({ left: Math.max(0, l - pad), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function renderPresets() {
  $('#presets').innerHTML = Array.from({ length: 8 }, (_, i) => {
    const m = mixes[i];
    return m
      ? `<button class="key pre" data-i="${i}"><span class="n">P${i + 1}</span> <span class="nm">${esc(m.name)}</span><i></i></button>`
      : `<button class="key pre empty" data-i="${i}"><span class="n">P${i + 1}</span> <span class="nm">New mix</span><span class="sr">: empty, make a mix</span><i></i></button>`;
  }).join('');
  ui();
}
$('#presets').addEventListener('click', (e) => {
  const b = e.target.closest('.pre'); if (!b) return;
  const m = mixes[+b.dataset.i];
  if (!m) { editMix(-1); return; }
  if (S.mix && S.mix.id === m.id && S.want) { toast('Playing ' + m.name); return; }
  startMix(m);
});
$('#play').addEventListener('click', toggle);
$('#dPlay').addEventListener('click', toggle);
$('#prev').addEventListener('click', back);
$('#next').addEventListener('click', nextAyah);
$('#dNext').addEventListener('click', () => $('#next').click());
$('#skip').addEventListener('click', () => { if (!S.eng) { toggle(); return; } skip(); });
function updateMix(fn) {                // change the playing mix, and its saved copy
  if (!S.mix) { toast('Pick a mix first'); return false; }
  fn(S.mix);
  const i = mixes.findIndex((x) => x.id === S.mix.id);
  if (i >= 0) { fn(mixes[i]); saveMixes(); }
  return true;
}
$('#order').addEventListener('click', () => {
  const ks = Object.keys(ORDER_NAME);
  let o;
  if (!updateMix((m) => { o = o || ks[(ks.indexOf(m.order) + 1) % ks.length]; m.order = o; })) return;
  if (S.eng) liveOrder(o);
  toast('Order: ' + ORDER_SHORT[o] + (S.mix.items.length < 2 ? ' (needs 2 or more items)' : ''));
  ui();
});
$('#kLoop').addEventListener('click', () => {
  let v;
  if (!updateMix((m) => { if (v === undefined) v = !m.loop; m.loop = v; })) return;
  if (S.eng) S.eng.setLoop(v);
  if (v && S.ended) S.ended = false;
  if (S.ch) prepareNext();
  toast('Loop ' + (v ? 'on' : 'off')); ui();
});
$('#kLang').addEventListener('click', () => {
  const ls = ['so', 'en', 'both', 'off'];
  set.lang = ls[(ls.indexOf(set.lang) + 1) % ls.length]; saveSet();
  toast({ so: 'Somali translation', en: 'English translation', both: 'Somali and English', off: 'Arabic only' }[set.lang]);
  ui(); renderAyah(); if (curView === 'vRead') renderRead();
});
$('#kSleep').addEventListener('click', () => {
  S.sleep = SLEEPS[(SLEEPS.indexOf(S.sleep) + 1) % SLEEPS.length];
  S.sleepAt = typeof S.sleep === 'number' && S.sleep ? Date.now() + S.sleep * 60000 : 0;
  toast(S.sleep === 's' ? 'Sleep at the end of this surah' : S.sleep ? `Sleep in ${S.sleep} minutes` : 'Sleep timer off');
  ui();
});
function applyLight() { if (set.light === 'amber') document.documentElement.setAttribute('data-light', 'amber'); else document.documentElement.removeAttribute('data-light'); }
$('#kLight').addEventListener('click', () => { set.light = set.light === 'amber' ? 'green' : 'amber'; saveSet(); applyLight(); });
$('#home').addEventListener('click', () => { const t = S.cur || S.preview; if (t && !t.d) { R.s = t.s; show('vRead'); } else toast(t ? 'Ruqyah dua playing' : 'Pick a preset to start'); });
function liveOrder(o) {                  // new order straight away: the rest of this round is re-planned after the item playing now
  const k = S.hist.findIndex((t, i) => i > S.hi && t.first);
  if (k > 0 && S.cur && S.cur.st) {
    S.hist.length = k;
    if (S.next && S.next.start >= k) dropNext();
    S.eng.load(S.cur.st); S.eng.playIdx = S.cur.item;
  }
  S.eng.setOrder(o);
  if (S.ch) prepareNext();
}
$('#kRuq').addEventListener('click', () => {
  if (isRuqyah()) { toggle(); return; }
  startMix(RUQYAH);
  toast('Ruqyah: ayahs and duas, on loop');
});
const vol = $('#vol');
{
  au.volume = 0.5;
  const canVol = !IOS && Math.abs(au.volume - 0.5) < 0.01;   // iPhone and iPad only use their own volume buttons
  au.volume = set.vol;
  $('#volrow').hidden = !canVol;
  vol.value = set.vol; vol.style.setProperty('--p', set.vol * 100 + '%');
  vol.addEventListener('input', () => { set.vol = +vol.value; au.volume = set.vol; vol.style.setProperty('--p', set.vol * 100 + '%'); saveSet(); ui(); });
}

/* ---------- sheets ---------- */
let lastFocus = null;
function openSheet(id) { lastFocus = document.activeElement; const s = $('#' + id); s.hidden = false; const f = s.querySelector('.js-close'); if (f) f.focus(); }
function closeSheet(s) { if (s.id === 'shRec') wheelDone(); s.hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
$$('.sheet').forEach((s) => {
  s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('.js-close')) closeSheet(s); });
});
document.addEventListener('keydown', (e) => {
  const open = $$('.sheet').find((s) => !s.hidden);
  if (e.key === 'Escape' && open) { closeSheet(open); return; }
  if (open || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return;
  if (e.key === ' ') { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight') $('#next').click();
  else if (e.key === 'ArrowLeft') back();
});
let tt = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2600); }

/* reciter */
const recOpts = (cur, first) => first + RECITERS.map((r) => `<option value="${r[0]}"${cur === r[0] ? ' selected' : ''}>${esc(r[1])}${r[2] !== 'Murattal' ? ' · ' + esc(r[2]) : ''}</option>`).join('');
/* Qari wheel: a drum of names with its own springy motion, so the glide, the tilt, the click and the
   colour change all move with the finger. Drag it, flick it (it glides on and lands with a soft spring),
   pull past either end (it stretches and springs back), or tap a name to roll it into the band.
   The name that lands in the band is the reciter. The real radio buttons stay in the page, hidden,
   so the keyboard (arrow keys) and screen readers work as on any list of choices. */
const wheel = $('#recList'), wBox = $('#wheel'), wBase = $('#wBase'), wBand = $('#wBand');
const STEP = 18 * Math.PI / 180;                     // each name sits 18 degrees further round the drum
const SPRING = { tau: 0.38, vs: 220, k: 170, z: 0.62 };   // glide length, hand-over speed, spring stiffness and damping ("Springy")
const W = { n: 0, inputs: [], base: [], band: [], h: 48, rad: 0, max: 0, p: 0, v: 0, mode: 'idle', target: 0, raf: 0, last: 0,
  cur: -1, drag: null, samples: [], wheelT: 0, dirty: false, armed: false, ac: null, buf: null, lastTick: 0, idleT: 0, ticks: 0 };
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
function renderRecs() {
  const list = [['rot', 'A different reciter each time', 'Changes with every surah or passage']].concat(RECITERS.map((r) => [r[0], r[1], r[2]]));
  wheel.innerHTML = list.map(([id, name, sub]) => `<li><label><input type="radio" name="rec" value="${id}"${set.rec === id ? ' checked' : ''}>${esc(name)}, ${esc(sub)}</label></li>`).join('');
  const row = ([, name, sub]) => `<div class="wrow" hidden><b>${esc(name)}</b><small>${esc(sub)}</small></div>`;
  wBase.innerHTML = list.map(row).join(''); wBand.innerHTML = list.map(row).join('');
  W.n = list.length; W.inputs = [...wheel.querySelectorAll('input')]; W.base = [...wBase.children]; W.band = [...wBand.children];
  W.cur = -1; W.armed = false; W.mode = 'idle'; W.v = 0; W.drag = null;
  $('#optLite').checked = set.lite; $('#optBasm').checked = set.basm; $('#optClick').checked = set.click;
}
function wheelMeasure() {
  W.h = wBox.clientHeight / 5 || 48; W.rad = W.h / STEP; W.max = (W.n - 1) * W.h;
}
const rubber = (o) => { const D = wBox.clientHeight || 240; return (1 - 1 / (o * 0.55 / D + 1)) * D; };   // the ends give, less and less
const wDisp = () => W.p < 0 ? -rubber(-W.p) : W.p > W.max ? W.max + rubber(W.p - W.max) : W.p;
W.disp = wDisp;
const wIdx = (x) => clamp(Math.round(x / W.h), 0, W.n - 1);
function wheelDraw() {
  W.dirty = false;
  const P = wDisp(), flat = REDUCE.matches;
  for (let k = 0; k < W.n; k++) {
    const d = (k * W.h - P) / W.h, th = d * STEP, b = W.base[k], h = W.band[k];
    if (Math.abs(th) > 1.2) { if (!b.hidden) b.hidden = true; if (!h.hidden) h.hidden = true; continue; }
    const y = flat ? d * W.h : W.rad * Math.sin(th), r = flat ? '' : ` perspective(600px) rotateX(${(-th * 57.2958).toFixed(2)}deg)`;
    b.hidden = false;
    b.style.transform = `translate3d(0,${(2 * W.h + y).toFixed(2)}px,0)${r}`;
    b.style.opacity = (flat ? Math.max(0, 1 - Math.abs(d) * 0.3) : Math.pow(Math.max(0, Math.cos(th)), 2.4)).toFixed(3);
    const near = Math.abs(d) < 1.6;
    h.hidden = !near;
    if (near) h.style.transform = `translate3d(0,${y.toFixed(2)}px,0)${r}`;
  }
  const i = wIdx(P);
  if (i !== W.cur) { if (W.cur >= 0) wheelTick(); W.cur = i; }
}
const wPaint = () => { if (!W.dirty) { W.dirty = true; requestAnimationFrame(wheelDraw); } };
function wheelStep(t) {
  let dt = Math.min(0.05, (t - W.last) / 1000);
  W.last = t;
  const o = SPRING, z = REDUCE.matches ? 1 : o.z;
  while (dt > 0) {                                   // small steps keep the spring exact on slow phones too
    const s = Math.min(0.004, dt);
    dt -= s;
    if (W.mode === 'glide') {
      W.v *= Math.exp(-s / o.tau); W.p += W.v * s;
      if (W.p < 0 || W.p > W.max) { W.mode = 'spring'; W.target = W.p < 0 ? 0 : W.max; }
      else if (Math.abs(W.v) < o.vs) { W.mode = 'spring'; W.target = wIdx(W.p + W.v * 0.1) * W.h; }
    } else if (W.mode === 'spring') {
      W.v += (-o.k * (W.p - W.target) - 2 * z * Math.sqrt(o.k) * W.v) * s; W.p += W.v * s;
      if (Math.abs(W.p - W.target) < 0.25 && Math.abs(W.v) < 6) { W.p = W.target; W.v = 0; W.mode = 'idle'; }
    }
  }
  wheelDraw();
  if (W.mode === 'glide' || W.mode === 'spring') { W.raf = requestAnimationFrame(wheelStep); return; }
  W.raf = 0;
  if (W.mode === 'idle' && W.armed) commitRec(wIdx(W.p));   // landed: this name is the reciter
}
function wheelGo() { if (!W.raf) { W.last = performance.now(); W.raf = requestAnimationFrame(wheelStep); } }
function wheelHalt() { if (W.raf) { cancelAnimationFrame(W.raf); W.raf = 0; } clearTimeout(W.wheelT); }
function wheelTo(i) {                    // roll row i into the band; it counts even if the sheet closes before it lands
  if (i < 0) return;
  if (W.mode === 'idle' && Math.abs(W.p - i * W.h) < 0.5) { commitRec(i); return; }
  W.mode = 'spring'; W.target = i * W.h;
  wheelGo();
}
function wheelAim() {                    // where the wheel is heading now
  if (W.mode === 'spring') return wIdx(W.target);
  if (W.mode === 'glide') return wIdx(W.p + W.v * SPRING.tau);
  return wIdx(wDisp());
}
function wheelDone() {                   // the sheet is closing: the name the wheel is landing on counts
  wheelHalt();
  if (W.armed && W.n) commitRec(wheelAim());
  W.mode = 'idle'; W.v = 0; W.drag = null; W.armed = false;
  if (W.n) { W.p = clamp(W.p, 0, W.max); W.p = wIdx(W.p) * W.h; }
  clickRest();
}
function clickReady() {                  // the click sound needs a tap before the browser lets it play
  if (!set.click) return;
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  try {
    if (!W.ac) W.ac = new C();
    if (W.ac.state !== 'running') W.ac.resume().catch(() => {});
    clearTimeout(W.idleT); W.idleT = setTimeout(clickRest, 4000);
  } catch (e) { W.ac = null; }
}
function clickRest() {                   // let the sound hardware go when the wheel is still, so the recitation has it to itself
  clearTimeout(W.idleT);
  if (W.ac && W.ac.state === 'running') W.ac.suspend().catch(() => {});
}
function wheelTick() {
  if (!W.armed) return;
  const now = performance.now();
  if (now - W.lastTick < 28) return;     // a fast spin: one click per frame at most
  W.lastTick = now; W.ticks++;
  try { if (navigator.vibrate && !IOS) navigator.vibrate(4); } catch (e) {}
  const ac = W.ac;
  if (!set.click || !ac) return;
  if (ac.state !== 'running') { ac.resume().catch(() => {}); return; }
  if (!W.buf) {                          // a 20 ms burst of noise that dies away fast: a dry mechanical click
    const n = Math.floor(ac.sampleRate * 0.02);
    W.buf = ac.createBuffer(1, n, ac.sampleRate);
    const d = W.buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 5);
  }
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = W.buf; f.type = 'bandpass'; f.frequency.value = 2700; f.Q.value = 2.5; g.gain.value = 1;
  src.connect(f); f.connect(g); g.connect(ac.destination);
  src.start();
  clearTimeout(W.idleT); W.idleT = setTimeout(clickRest, 2500);
}
function commitRec(i) {
  const inp = W.inputs[i];
  if (!inp) return;
  inp.checked = true;
  if (inp.value !== set.rec) chooseRec(inp.value);
}
function chooseRec(id) {
  set.rec = id; saveSet();
  const live = !!(S.eng && S.cur);
  if (live) { liveReciter(id); countQari(id); }
  toast(id === 'rot' ? 'A different reciter ' + (live ? 'from the next surah' : 'each time') : 'Reciter: ' + REC[id].name);
  ui();
}
wBox.addEventListener('pointerdown', (e) => {
  if (e.button > 0 || W.drag) return;
  W.armed = true; clickReady();
  try { wBox.setPointerCapture(e.pointerId); } catch (x) {}
  const moving = (W.mode === 'glide' || W.mode === 'spring') && Math.abs(W.v) > 150;
  wheelHalt();
  const t = performance.now();
  W.mode = 'drag'; W.v = 0;
  W.drag = { id: e.pointerId, y: e.clientY, p: W.p, t, moved: 0, moving };
  W.samples = [{ t, p: W.p }];
});
wBox.addEventListener('pointermove', (e) => {
  const g = W.drag;
  if (!g || e.pointerId !== g.id) return;
  const dy = e.clientY - g.y, t = performance.now();
  g.moved = Math.max(g.moved, Math.abs(dy));
  W.p = g.p - dy;
  W.samples.push({ t, p: W.p });
  while (W.samples.length > 2 && t - W.samples[0].t > 100) W.samples.shift();
  wPaint();
});
function wheelRelease(e, cancel) {
  const g = W.drag;
  if (!g || e.pointerId !== g.id) return;
  W.drag = null; clickReady();
  const t = performance.now();
  if (!cancel && g.moved < 6 && t - g.t < 350) {
    if (g.moving) { W.mode = 'spring'; W.target = wIdx(wDisp()) * W.h; wheelGo(); return; }   // a tap on a spinning wheel just stops it
    const r = wBox.getBoundingClientRect(), off = e.clientY - (r.top + r.height / 2);         // a tap on a name rolls it into the band
    const d = REDUCE.matches ? off / W.h : Math.asin(clamp(off / W.rad, -1, 1)) / STEP;
    wheelTo(wIdx(wDisp() + d * W.h));
    return;
  }
  const a = W.samples[0], b = W.samples[W.samples.length - 1];
  W.v = !cancel && t - b.t < 60 && b.t > a.t ? clamp((b.p - a.p) / ((b.t - a.t) / 1000), -7000, 7000) : 0;
  if (W.p < 0 || W.p > W.max) { W.mode = 'spring'; W.target = W.p < 0 ? 0 : W.max; } else W.mode = 'glide';
  wheelGo();
}
wBox.addEventListener('pointerup', (e) => wheelRelease(e, false));
wBox.addEventListener('pointercancel', (e) => wheelRelease(e, true));
wBox.addEventListener('wheel', (e) => {     // mouse wheel and trackpad
  e.preventDefault();
  if (W.drag) return;
  W.armed = true; clickReady();
  if (e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50) {   // a mouse with notches: one name per notch
    if (!e.deltaY) return;
    const from = W.mode === 'spring' ? wIdx(W.target) : wIdx(wDisp());
    clearTimeout(W.wheelT);
    wheelTo(clamp(from + Math.sign(e.deltaY), 0, W.n - 1));
    return;
  }
  wheelHalt();                           // a trackpad: the wheel follows the fingers, then lands
  W.mode = 'wheel'; W.v = 0;
  W.p = clamp(W.p + e.deltaY * (e.deltaMode === 1 ? W.h : e.deltaMode === 2 ? W.h * 5 : 1), -W.h * 2, W.max + W.h * 2);
  wPaint();
  W.wheelT = setTimeout(() => { W.mode = 'glide'; W.v = 0; wheelGo(); }, 90);
}, { passive: false });
wheel.addEventListener('change', (e) => {  // arrow keys (or a screen reader) on the hidden choices
  W.armed = true; clickReady();
  wheelTo(W.inputs.indexOf(e.target));
});
$('#kRec').addEventListener('click', () => {
  clickReady();
  renderRecs(); openSheet('shRec');
  wheelMeasure();
  W.p = Math.max(0, W.inputs.findIndex((x) => x.checked)) * W.h;
  wheelDraw();
});
$('#optClick').addEventListener('change', (e) => { set.click = e.target.checked; saveSet(); if (set.click) clickReady(); else clickRest(); });
function liveReciter(id) {               // switch reciter mid-play: the ayah playing now starts again in the new voice
  S.eng.setLiveRec(id);
  if (id === 'rot') return;              // rotation starts with the next item
  for (let i = Math.max(0, S.hi); i < S.hist.length; i++) if (!S.hist[i].d) S.hist[i].rec = id;
  dropNext();
  if (S.cur.d) { if (S.ch) prepareNext(); return; }   // a dua is playing: the change shows from the next ayah
  playChunk(directChunk(S.hi));
  saveLast(); mediaMeta();
}
$('#optLite').addEventListener('change', (e) => { set.lite = e.target.checked; saveSet(); });
$('#optBasm').addEventListener('change', (e) => { set.basm = e.target.checked; saveSet(); if (S.eng) S.eng.basmala = set.basm; });
$('#optLite').addEventListener('change', () => { if (S.ch) { dropNext(); prepareNext(); } });

/* scopes for random picks */
const SCOPES = [['all', 'Whole Quran'], ['j:30', 'Juz Amma'], ['j:28-30', 'Juz 28–30'], ['mk', 'Makki'], ['md', 'Madani']];
const scopeOpts = (cur, first = '') => first + SCOPES.map(([v, n]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${n}</option>`).join('')
  + '<optgroup label="Juz">' + Array.from({ length: 30 }, (_, i) => `<option value="j:${i + 1}"${cur === 'j:' + (i + 1) ? ' selected' : ''}>Juz ${i + 1}</option>`).join('') + '</optgroup>'
  + '<optgroup label="Within one surah">' + SURAH.map((x, i) => `<option value="s:${i + 1}"${cur === 's:' + (i + 1) ? ' selected' : ''}>${i + 1}. ${esc(x[0])}</option>`).join('') + '</optgroup>';
const surahOpts = (cur) => SURAH.map((x, i) => `<option value="${i + 1}"${cur === i + 1 ? ' selected' : ''}>${i + 1}. ${esc(x[0])} · ${x[4]} ayahs</option>`).join('');

/* random */
const RS = { k: 'ra', n: 5, sc: 'all' };
const KINDS = [['ra', 'Random ayah'], ['rp', 'Random passage'], ['rs', 'Random surah']];
function renderRand() {
  const chip = (attr, v, n, on) => `<button class="chip" data-${attr}="${v}" aria-pressed="${on}">${n}</button>`;
  $('#rkChips').innerHTML = KINDS.map(([v, n]) => chip('k', v, n, RS.k === v)).join('');
  $('#rnChips').innerHTML = [3, 5, 7, 10, 15, 20].map((n) => chip('n', n, n + ' ayahs', RS.n === n)).join('');
  $('#rnWrap').hidden = RS.k !== 'rp';
  $('#rsChips').innerHTML = SCOPES.map(([v, n]) => chip('sc', v, n, RS.sc === v)).join('');
  $('#rsSel').innerHTML = scopeOpts(SCOPES.some(([v]) => v === RS.sc) ? '' : RS.sc, '<option value="">Choose…</option>');
  const what = { ra: 'one random ayah', rp: `a random passage of ${RS.n} ayahs`, rs: 'a random whole surah (no repeats until each has played)' }[RS.k];
  $('#rDesc').textContent = `Plays ${what} from ${scopeName(RS.sc)}, then another, until you stop.`;
}
const randMix = () => ({ id: 'rand-' + RS.k + '-' + RS.sc + (RS.k === 'rp' ? '-' + RS.n : ''), name: `${KINDS.find(([v]) => v === RS.k)[1]} · ${scopeName(RS.sc)}`, items: [RS.k === 'rp' ? { k: 'rp', sc: RS.sc, n: RS.n } : { k: RS.k, sc: RS.sc }], loop: true });
$('#kRand').addEventListener('click', () => { renderRand(); openSheet('shRand'); });
$('#newRand').addEventListener('click', () => { renderRand(); openSheet('shRand'); });
$('#shRand').addEventListener('click', (e) => {
  const c = e.target.closest('.chip'); if (!c) return;
  if (c.dataset.k) RS.k = c.dataset.k;
  if (c.dataset.n) RS.n = +c.dataset.n;
  if (c.dataset.sc) RS.sc = c.dataset.sc;
  renderRand();
});
$('#rsSel').addEventListener('change', (e) => { if (e.target.value) { RS.sc = e.target.value; renderRand(); } });
$('#rGo').addEventListener('click', () => { closeSheet($('#shRand')); startMix(randMix()); });
$('#rSave').addEventListener('click', () => {
  const m = cleanMix(Object.assign(randMix(), { id: newId() }));
  mixes.push(m); saveMixes(); renderPresets(); if (curView === 'vMix') renderMixes();
  toast('Saved: ' + m.name + (mixes.length <= 8 ? ` (preset P${mixes.length})` : ''));
});

/* mix editor */
const ED = { mix: null, idx: -1, add: 's', delArm: 0 };
function editMix(idx, seed) {
  ED.idx = idx; ED.add = 's'; ED.delArm = 0;
  ED.mix = idx >= 0 ? cleanMix(JSON.parse(JSON.stringify(mixes[idx]))) : cleanMix({ id: newId(), name: '', items: seed ? [seed] : [], order: 'fwd', loop: false });
  $('#shMixT').textContent = idx >= 0 ? 'Edit mix' : 'New mix';
  $('#mxName').value = ED.mix.name === 'My mix' && idx < 0 ? '' : ED.mix.name;
  $('#mxLoop').checked = ED.mix.loop;
  $('#mxRec').innerHTML = `<option value="">My reciter (set on the player)</option><option value="rot"${ED.mix.rec === 'rot' ? ' selected' : ''}>A different reciter each time</option>` + recOpts(ED.mix.rec, '');
  $('#mxDel').hidden = idx < 0; $('#mxDel').textContent = 'Delete';
  renderEd(); renderAdd();
  openSheet('shMix');
}
function renderEd() {
  const its = ED.mix.items;
  $('#mxItems').innerHTML = its.map((it, i) => `<li class="it"><b>${i + 1}. ${esc(itemLabel(it))}</b><span class="ops">
    <button class="ib" data-mv="-1" data-i="${i}" aria-label="Move up"${i ? '' : ' disabled'}>↑</button><button class="ib" data-mv="1" data-i="${i}" aria-label="Move down"${i < its.length - 1 ? '' : ' disabled'}>↓</button><button class="ib" data-rm="${i}" aria-label="Remove">✕</button></span>
    <select data-rec="${i}" aria-label="Reciter for item ${i + 1}">${recOpts(it.rec, '<option value="">Mix reciter</option>')}</select></li>`).join('');
  $('#mxEmpty').hidden = its.length > 0;
  $('#mxOrder').innerHTML = Object.entries(ORDER_NAME).map(([k, n]) => `<button class="chip" data-o="${k}" aria-pressed="${ED.mix.order === k}">${n}</button>`).join('');
  const nm = its.map((it) => (it.k === 's' ? sName(it.s) : itemLabel(it)));
  const f = nm.join(' → '), r = nm.slice().reverse().join(' → ');
  $('#mxOrderHint').textContent = its.length < 2 ? 'Order matters once the mix has two or more items.' : {
    fwd: f, rev: r, both: `${f}, then ${r}`, shuf: 'A new random order every round, never the same item twice in a row.',
  }[ED.mix.order] + (ED.mix.loop ? ', and again.' : '.');
}
function renderAdd() {
  $('#addChips').innerHTML = [['s', 'Surah'], ['r', 'Ayahs'], ['j', 'Juz'], ['x', 'Random']].map(([k, n]) => `<button class="chip" data-a="${k}" aria-pressed="${ED.add === k}">${n}</button>`).join('');
  const f = $('#addForm');
  if (ED.add === 's') f.innerHTML = `<label class="f">Surah<select id="aS">${surahOpts(1)}</select></label><button class="btn" id="aGo">+ Add this surah</button>`;
  if (ED.add === 'r') f.innerHTML = `<div class="grid3"><label class="f">Surah<select id="aS">${surahOpts(2)}</select></label><label class="f">From ayah<input type="number" id="aA" min="1" max="286" value="255" inputmode="numeric"></label><label class="f">To ayah<input type="number" id="aB" min="1" max="286" value="257" inputmode="numeric"></label></div><button class="btn" id="aGo">+ Add these ayahs</button>`;
  if (ED.add === 'j') f.innerHTML = `<label class="f">Juz<select id="aJ">${Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}">Juz ${i + 1} · starts ${esc(sName(JUZ[i][0]))} ${JUZ[i][0]}:${JUZ[i][1]}</option>`).join('')}</select></label><button class="btn" id="aGo">+ Add this juz</button>`;
  if (ED.add === 'x') f.innerHTML = `<div class="grid2"><label class="f">Kind<select id="aK">${KINDS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label><label class="f">From<select id="aSc">${scopeOpts('all')}</select></label></div>
    <label class="f" id="aNw" hidden>Passage length<select id="aN">${[3, 5, 7, 10, 15, 20].map((n) => `<option value="${n}"${n === 5 ? ' selected' : ''}>${n} ayahs</option>`).join('')}</select></label><button class="btn" id="aGo">+ Add random pick</button>`;
}
$('#addChips').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) { ED.add = c.dataset.a; renderAdd(); } });
$('#addForm').addEventListener('change', (e) => {
  if (e.target.id === 'aK') $('#aNw').hidden = e.target.value !== 'rp';
  if (e.target.id === 'aS' && ED.add === 'r') {
    const n = COUNT[+e.target.value - 1], a = $('#aA'), b = $('#aB');
    a.max = b.max = n; a.value = 1; b.value = n;
  }
});
$('#addForm').addEventListener('click', (e) => {
  if (!e.target.closest('#aGo')) return;
  let it;
  if (ED.add === 's') it = { k: 's', s: +$('#aS').value };
  if (ED.add === 'r') it = { k: 'r', s: +$('#aS').value, a: +$('#aA').value, b: +$('#aB').value };
  if (ED.add === 'j') it = { k: 'j', j: +$('#aJ').value };
  if (ED.add === 'x') { const k = $('#aK').value; it = { k, sc: $('#aSc').value }; if (k === 'rp') it.n = +$('#aN').value; }
  it = cleanItem(it);
  if (!it) return;
  ED.mix.items.push(it); renderEd();
  toast('Added: ' + itemLabel(it));
});
$('#mxItems').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const its = ED.mix.items;
  if (b.dataset.rm != null) its.splice(+b.dataset.rm, 1);
  if (b.dataset.mv != null) { const i = +b.dataset.i, j = i + +b.dataset.mv; if (j >= 0 && j < its.length) [its[i], its[j]] = [its[j], its[i]]; }
  renderEd();
});
$('#mxItems').addEventListener('change', (e) => {
  const i = e.target.dataset.rec; if (i == null) return;
  const it = ED.mix.items[+i];
  if (e.target.value) it.rec = e.target.value; else delete it.rec;
});
$('#mxOrder').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) { ED.mix.order = c.dataset.o; renderEd(); } });
$('#mxLoop').addEventListener('change', (e) => { ED.mix.loop = e.target.checked; renderEd(); });
$('#mxRec').addEventListener('change', (e) => { ED.mix.rec = e.target.value; });
function saveEd() {
  if (!ED.mix.items.length) { toast('Add something to play first'); return null; }
  ED.mix.name = $('#mxName').value.trim() || ED.mix.items.slice(0, 3).map((it) => (it.k === 's' ? sName(it.s) : itemLabel(it))).join(' · ');
  const m = cleanMix(ED.mix);
  if (ED.idx >= 0 && mixes[ED.idx]) mixes[ED.idx] = m; else mixes.push(m);
  saveMixes();
  if (S.mix && S.mix.id === m.id) S.mix = cleanMix(m);   // takes full effect from the next start
  renderPresets(); if (curView === 'vMix') renderMixes();
  closeSheet($('#shMix'));
  return m;
}
$('#mxSave').addEventListener('click', () => { const m = saveEd(); if (m) toast('Saved: ' + m.name); });
$('#mxPlay').addEventListener('click', () => { const m = saveEd(); if (m) startMix(m); });
$('#mxDel').addEventListener('click', () => {
  if (ED.idx < 0) return;
  if (!ED.delArm) { ED.delArm = setTimeout(() => { ED.delArm = 0; $('#mxDel').textContent = 'Delete'; }, 3000); $('#mxDel').textContent = 'Tap again to delete'; return; }
  clearTimeout(ED.delArm); ED.delArm = 0;
  const [m] = mixes.splice(ED.idx, 1); saveMixes();
  renderPresets(); renderMixes(); closeSheet($('#shMix')); toast('Deleted: ' + m.name);
});
$('#newMix').addEventListener('click', () => editMix(-1));

/* ---------- views ---------- */
let curView = 'vPlay';
function show(v) {
  curView = v;
  $$('.view').forEach((x) => (x.hidden = x.id !== v));
  $$('.nav').forEach((b) => b.setAttribute('aria-current', String(b.dataset.v === v)));
  if (v === 'vSurah') renderSurahs();
  if (v === 'vMix') renderMixes();
  if (v === 'vRead') { if (S.cur && !S.cur.d && set.follow && R.s !== S.cur.s && !R.pinned) R.s = S.cur.s; R.pinned = false; renderRead(); }
  dock();
  try { history.replaceState(null, '', v === 'vPlay' ? location.pathname + location.search : '#' + { vSurah: 'surahs', vMix: 'mixes', vRead: 'read' }[v]); } catch (e) {}
}
$$('.nav').forEach((b) => b.addEventListener('click', () => show(b.dataset.v)));
$('#dTx').addEventListener('click', () => show('vPlay'));

/* surahs */
const SF = { f: 'all' };
const norm = (s) => String(s).toLowerCase().replace(/[ً-ٰٟۖ-ۭ]/g, '').replace(/[^a-z0-9ء-ي]/g, '').replace(/(.)\1+/g, '$1');
const adhoc = (name, items, loop = false) => ({ id: 'adhoc', name, items, loop });
function renderSurahs() {
  $('#sChips').innerHTML = [['all', 'All 114'], ['amma', 'Juz Amma'], ['mk', 'Makki'], ['md', 'Madani'], ['juz', 'By juz']].map(([k, n]) => `<button class="chip" data-f="${k}" aria-pressed="${SF.f === k}">${n}</button>`).join('');
  const q = $('#sq').value.trim(), nq = norm(q), cur = S.cur ? S.cur.s : 0;
  if (SF.f === 'juz') {
    const rows = JUZ.map(([s, a], i) => ({ j: i + 1, s, a })).filter((r) => !q || String(r.j) === q || norm(sName(r.s)).includes(nq));
    $('#sCount').textContent = rows.length + ' juz';
    $('#sList').innerHTML = rows.map((r) => `<li class="row${S.cur && !S.cur.d && juzOf(S.cur.s, Math.max(1, S.cur.a)) === r.j ? ' on' : ''}"><button class="hit" data-juz="${r.j}"><span class="badge">${r.j}</span><span class="tx"><b>Juz ${r.j}</b><small>Starts at ${esc(sName(r.s))} ${r.s}:${r.a}</small></span></button></li>`).join('');
    return;
  }
  const bare = (v) => norm(v).replace(/^(al|an|as|at|ad|ar|az|ash|adh|ath)(?=..)/, '');
  const score = ({ s, x }) => {           // best matches first: exact name, then name start, then anywhere
    if (/^\d+$/.test(q)) return String(s) === q ? 0 : String(s).startsWith(q) ? 1 : 9;
    const names = [x[0], x[1]];
    if (names.some((v) => norm(v) === nq || bare(v) === nq)) return 0;
    if (names.some((v) => norm(v).startsWith(nq) || bare(v).startsWith(nq))) return 1;
    return [x[0], x[1], x[2], x[3]].some((v) => norm(v).includes(nq)) ? 2 : 9;
  };
  const rows = SURAH.map((x, i) => ({ s: i + 1, x })).filter(({ s, x }) => {
    if (SF.f === 'amma' && s < 78) return false;
    if ((SF.f === 'mk' && x[5] !== 'M') || (SF.f === 'md' && x[5] !== 'D')) return false;
    return true;
  }).map((r) => Object.assign(r, { sc: q ? score(r) : 0 })).filter((r) => r.sc < 9).sort((a, b) => a.sc - b.sc || a.s - b.s);
  $('#sCount').textContent = rows.length === 1 ? '1 surah' : rows.length + ' surahs';
  $('#sList').innerHTML = rows.map(({ s, x }) => `<li class="row${s === cur ? ' on' : ''}"><button class="hit" data-play="${s}"><span class="sr">Play </span><span class="badge">${s}</span><span class="tx"><b>${esc(x[0])}</b><small>${esc(x[2])} · ${x[4]} ayahs · ${x[5] === 'M' ? 'Makki' : 'Madani'}</small></span><span class="arn" lang="ar">${esc(x[3])}</span></button><button class="ib" data-add="${s}" aria-label="Add ${esc(x[0])} to a mix"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></li>`).join('') || '<li class="hint">No surah matches that. Try a number from 1 to 114.</li>';
}
$('#sq').addEventListener('input', renderSurahs);
$('#sChips').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) { SF.f = c.dataset.f; renderSurahs(); } });
$('#sList').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.play) { const s = +b.dataset.play; startMix(adhoc(`${s} ${sName(s)}`, [{ k: 's', s }])); renderSurahs(); }
  if (b.dataset.juz) { const j = +b.dataset.juz; startMix(adhoc(`Juz ${j}`, [{ k: 'j', j }])); renderSurahs(); }
  if (b.dataset.add) openAdd(+b.dataset.add);
});
let addS = 1;
function openAdd(s) {
  addS = s;
  $('#shAddT').textContent = 'Add ' + sName(s) + ' to…';
  $('#addList').innerHTML = `<li class="row"><button class="hit" data-new="1"><span class="badge">+</span><span class="tx"><b>A new mix</b><small>Starts with ${esc(sName(s))}</small></span></button></li>`
    + mixes.map((m, i) => `<li class="row"><button class="hit" data-i="${i}"><span class="badge">${i < 8 ? 'P' + (i + 1) : '·'}</span><span class="tx"><b>${esc(m.name)}</b><small>${esc(mixSummary(m))}</small></span></button></li>`).join('');
  openSheet('shAdd');
}
$('#addList').addEventListener('click', (e) => {
  const b = e.target.closest('.hit'); if (!b) return;
  closeSheet($('#shAdd'));
  if (b.dataset.new) { editMix(-1, { k: 's', s: addS }); return; }
  const m = mixes[+b.dataset.i]; m.items.push({ k: 's', s: addS }); saveMixes();
  if (S.mix && S.mix.id === m.id) S.mix = cleanMix(m);
  toast(`Added ${sName(addS)} to ${m.name}`);
});

/* mixes */
function renderMixes() {
  $('#mList').innerHTML = mixes.map((m, i) => `<li class="row${S.mix && S.mix.id === m.id ? ' on' : ''}"><button class="hit" data-i="${i}"><span class="sr">Play </span><span class="badge">${i < 8 ? 'P' + (i + 1) : '·'}</span><span class="tx"><b>${esc(m.name)}</b><small>${esc(mixSummary(m))}</small></span></button>
    <button class="ib" data-up="${i}" aria-label="Move ${esc(m.name)} up"${i ? '' : ' disabled'}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    <button class="ib go" data-edit="${i}" aria-label="Edit ${esc(m.name)}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg></button></li>`).join('') || '<li class="hint">No mixes yet. Make one with “+ New mix”.</li>';
}
$('#mList').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.edit) editMix(+b.dataset.edit);
  else if (b.dataset.up) { const i = +b.dataset.up; [mixes[i - 1], mixes[i]] = [mixes[i], mixes[i - 1]]; saveMixes(); renderMixes(); renderPresets(); }
  else if (b.dataset.i) startMix(mixes[+b.dataset.i]);
});

/* read */
const R = { s: S.preview ? S.preview.s : 1, pinned: false };
$('#rSel').innerHTML = surahOpts(R.s);
async function renderRead() {
  const s = R.s;
  $('#rSel').value = s;
  $('#follow').checked = set.follow;
  const d = await text(s);
  if (R.s !== s) return;
  if (!d) { $('#rBody').innerHTML = '<p class="hint">Couldn’t load this surah’s text. Check your connection.</p>'; return; }
  const bas = s !== 1 && s !== 9 ? `<p class="basm" lang="ar">${esc(BASMALA)}</p>` : '';
  $('#rBody').innerHTML = bas + '<ol class="ayl">' + d.ar.map((ar, i) => `<li class="ay" data-a="${i + 1}" tabindex="0" aria-label="Ayah ${i + 1}: play from here"><div class="aymeta"><b>${s}:${i + 1}</b><span>${SAJ.has(s + ':' + (i + 1)) ? '۩ Sajdah' : ''}</span></div><p class="ar" lang="ar">${esc(ar)} <span class="n">۝${arNum(i + 1)}</span></p>${trHtml(d, i)}</li>`).join('') + '</ol>';
  markRead(false);
}
function markRead(scroll) {
  if (curView !== 'vRead') return;
  if (S.cur && S.cur.d) return;
  if (S.cur && set.follow && S.cur.s !== R.s && scroll) { R.s = S.cur.s; renderRead().then(() => markRead(true)); return; }
  $$('#rBody .ay.on').forEach((x) => x.classList.remove('on'));
  if (!S.cur || S.cur.s !== R.s) return;
  const el = $(`#rBody .ay[data-a="${Math.max(1, S.cur.a)}"]`);
  if (!el) return;
  el.classList.add('on');
  if (set.follow) el.scrollIntoView({ block: 'center', behavior: scroll && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
}
$('#rSel').addEventListener('change', (e) => { R.s = +e.target.value; renderRead(); $('#vRead').scrollTop = 0; });
$('#rPrev').addEventListener('click', () => { R.s = R.s > 1 ? R.s - 1 : 114; renderRead(); $('#vRead').scrollTop = 0; });
$('#rNext').addEventListener('click', () => { R.s = R.s < 114 ? R.s + 1 : 1; renderRead(); $('#vRead').scrollTop = 0; });
$('#rPlay').addEventListener('click', () => startMix(adhoc(`${R.s} ${sName(R.s)}`, [{ k: 's', s: R.s }])));
$('#follow').addEventListener('change', (e) => { set.follow = e.target.checked; saveSet(); if (set.follow) markRead(true); });
const setFs = (v) => { set.fs = clamp(v, 18, 48); document.documentElement.style.setProperty('--fs', set.fs + 'px'); saveSet(); };
$('#fsUp').addEventListener('click', () => setFs(set.fs + 2));
$('#fsDown').addEventListener('click', () => setFs(set.fs - 2));
function playFrom(el) {
  const a = +el.dataset.a, s = R.s;
  startMix(adhoc(`${sName(s)} from ${s}:${a}`, [{ k: 'r', s, a, b: COUNT[s - 1] }]));
}
$('#rBody').addEventListener('click', (e) => { const el = e.target.closest('.ay'); if (el) playFrom(el); });
$('#rBody').addEventListener('keydown', (e) => { const el = e.target.closest('.ay'); if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); playFrom(el); } });

/* about and backup */
function renderRuqInfo() {
  const groups = { Sunnah: [], Narration: [], Scholars: [], Dua: [] };
  for (const [it, kind, why, ref, rep] of RUQYAH_PARTS) if (!rep) groups[kind].push(kind === 'Dua'
    ? `<li><span lang="ar" class="arn">${esc(DUAS[it.d].ar)}</span><br>${esc(DUAS[it.d].en)} <i>(${esc(DUAS[it.d].ref)})</i></li>`
    : `<li>${esc(itemLabel(it))}${why ? ' · ' + esc(why) : ''}${ref ? ` <i>(${esc(ref)})</i>` : ''}</li>`);
  $('#ruqInfo').innerHTML = `<p><b>From the Sunnah</b>: authentic hadith tie these to ruqyah or protection.</p><ul>${groups.Sunnah.join('')}</ul>`
    + `<p><b>From the hadith of Abu Layla</b> (Ibn Majah 3549): the Prophet ﷺ recited these over an afflicted man, and he stood up healed. Its chain is weak (al-Albani; Darussalam), but most ruqyah lists come from it.</p><ul>${groups.Narration.join('')}</ul>`
    + `<p><b>Recited by scholars in ruqyah</b>, with no hadith naming them: the ayahs on sihr (as listed by Shaykh Ibn Baz), the ayahs of healing, and the ayah on the evil eye.</p><ul>${groups.Scholars.join('')}</ul>`
    + `<p><b>Authentic duas</b>, read in the Hisn al-Muslim recordings. Each plays once; say the ones marked 3 or 7 times yourself.</p><ul class="duas">${groups.Dua.join('')}</ul>`
    + `<p>For the home, <b>Mixes</b> also has <b>Al-Baqarah for the home</b>, the whole surah: the devil flees from a house in which it is recited, and the magicians cannot withstand it (Muslim 780, 804).</p>`;
}
$('#kInfo').addEventListener('click', () => { $('#bkText').value = JSON.stringify(mixes); renderRuqInfo(); $('#optCount').checked = Tally.on; openSheet('shInfo'); });
$('#bkCopy').addEventListener('click', async () => {
  const v = $('#bkText').value;
  try { await navigator.clipboard.writeText(v); toast('Copied'); } catch (e) { $('#bkText').select(); toast('Select all and copy'); }
});
$('#bkLoad').addEventListener('click', () => {
  let arr;
  try { arr = JSON.parse($('#bkText').value); } catch (e) { toast("That code isn't a mixes backup"); return; }
  if (!Array.isArray(arr)) { toast("That code isn't a mixes backup"); return; }
  const add = arr.map(cleanMix).filter((m) => m && m.items.length);
  let n = 0;
  const same = (a, b) => a.name === b.name && JSON.stringify([a.items, a.order, a.loop, a.rec]) === JSON.stringify([b.items, b.order, b.loop, b.rec]);
  let dup = 0;
  for (const m of add) {
    if (mixes.some((x) => same(x, m))) { dup++; continue; }   // importing the same backup twice adds nothing twice
    if (mixes.some((x) => x.id === m.id)) m.id = newId();
    mixes.push(m); n++;
  }
  saveMixes(); renderPresets(); renderMixes(); toast(n ? `Added ${n} mix${n > 1 ? 'es' : ''}` + (dup ? ` (${dup} already here)` : '') : dup ? 'Those mixes are already here' : 'No mixes found in that code');
});
$('#bkReset').addEventListener('click', () => {
  let n = 0;
  for (const m of STARTER) if (!mixes.some((x) => x.id === m.id)) { mixes.push(cleanMix(m)); n++; }
  saveMixes(); renderPresets(); renderMixes(); $('#bkText').value = JSON.stringify(mixes);
  toast(n ? `Restored ${n} starter mix${n > 1 ? 'es' : ''}` : 'All starter mixes are already there');
});

/* ---------- start ---------- */
au.addEventListener('play', syncSession); au.addEventListener('pause', syncSession);
document.documentElement.style.setProperty('--fs', set.fs + 'px');
applyLight();
renderPresets();
renderAyah();
show({ '#surahs': 'vSurah', '#mixes': 'vMix', '#read': 'vRead' }[location.hash] || 'vPlay');
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'))
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
/* for the automated tests only: read-only view of the player state */
/* ---------- anonymous counts (see tally.js) ----------
   GoatCounter site "telcusub" shows, by country: how often Tilawa is opened, what kind of thing is
   played, and which Qari. The names people give their own mixes are never sent. */
Tally.start('telcusub');
Tally.visit();
function countPlay(mix, resume) {
  const id = mix.id || '', it = mix.items[0] || {};
  let p, t;
  if (resume) { p = 'play/continue'; t = 'Play: carry on where I left off'; }
  else if (id === RUQYAH.id) { p = 'play/ruqyah'; t = 'Play: RUQYAH key (ayahs and duas)'; }
  else if (STARTER.some((x) => x.id === id)) { p = 'play/mix/' + id; t = 'Mix: ' + STARTER.find((x) => x.id === id).name; }
  else if (/^rand-(ra|rp|rs)-/.test(id)) { p = 'play/random/' + it.k + '/' + (it.sc || 'all'); t = 'Random: ' + mix.name; }
  else if (id === 'adhoc' && it.k === 's' && mix.items.length === 1) { p = 'play/surah/' + it.s; t = 'Surah ' + it.s + ' · ' + sName(it.s); }
  else if (id === 'adhoc' && it.k === 'j') { p = 'play/juz/' + it.j; t = 'Juz ' + it.j; }
  else if (id === 'adhoc' && it.k === 'r') { p = 'play/from-ayah/' + it.s; t = 'From an ayah in Surah ' + it.s + ' · ' + sName(it.s); }
  else { p = 'play/my-mix'; t = 'Mix: one of my own'; }
  Tally.event(p, t);
  countQari(mix.rec || set.rec);
}
function countQari(id) {
  if (!id) return;
  Tally.event('qari/' + id, 'Qari: ' + (id === 'rot' ? 'a different one each time' : REC[id] ? REC[id].name + (REC[id].style !== 'Murattal' ? ' · ' + REC[id].style : '') : id));
}
$('#optCount').addEventListener('change', (e) => {
  Tally.on = e.target.checked;
  toast(e.target.checked ? 'Anonymous counts: on' : 'Anonymous counts: off. Nothing is sent');
});
if (TEST) window.__tl = { S, mixes, set, log: LOG, hostOk, startMix, au, wheel: W, tally: Tally, get mixesNow() { return mixes; } };
}
