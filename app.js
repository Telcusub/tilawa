/* Tilawa: Quran mix player. Plays the tracks the mix engine (engine.js) hands it, one ayah at a time,
   through a single <audio> element (the most reliable way to keep playing with the phone locked). */
{
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad3 = (n) => String(n).padStart(3, '0');
const arNum = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const { Engine, sources, itemLabel, mixSummary, cleanMix, cleanItem, scopeName, juzOf, COUNT, REC, ORDER_NAME } = TL;
const SAJ = new Set(SAJDA.map(([s, a]) => s + ':' + a));
const sName = (s) => SURAH[s - 1][0];

/* ---------- saved on this device ---------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem('tl.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tl.' + k, JSON.stringify(v)); } catch (e) {} },
};
const set = Object.assign({ rec: 'alafasy', lang: 'so', light: 'green', vol: 1, lite: false, basm: true, fs: 28, follow: true }, LS.get('set', {}));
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
  { id: 'ruqyah', name: 'Ruqyah (ilaj)', loop: true, items: [
    { k: 's', s: 1 }, { k: 'r', s: 2, a: 1, b: 5 }, { k: 'r', s: 2, a: 102, b: 102 }, { k: 'r', s: 2, a: 163, b: 164 }, { k: 'r', s: 2, a: 255, b: 257 },
    { k: 'r', s: 2, a: 284, b: 286 }, { k: 'r', s: 3, a: 18, b: 19 }, { k: 'r', s: 7, a: 54, b: 56 }, { k: 'r', s: 7, a: 117, b: 122 },
    { k: 'r', s: 10, a: 81, b: 82 }, { k: 'r', s: 20, a: 69, b: 69 }, { k: 'r', s: 23, a: 115, b: 118 }, { k: 'r', s: 37, a: 1, b: 10 },
    { k: 'r', s: 46, a: 29, b: 32 }, { k: 'r', s: 55, a: 33, b: 36 }, { k: 'r', s: 59, a: 21, b: 24 }, { k: 'r', s: 72, a: 1, b: 9 },
    { k: 's', s: 109 }, { k: 's', s: 112 }, { k: 's', s: 113 }, { k: 's', s: 114 }] },
];
const FIRST_STARTERS = ['saffat-qaf', 'rand-ayah', 'rand-passage', 'rand-surah', 'amma', 'kursi', 'mulk-sajdah', 'yasin-rahman', 'kahf', 'quls'];
const stored = LS.get('mixes', null);
let mixes = (Array.isArray(stored) ? stored : STARTER).map(cleanMix).filter(Boolean);
const saveMixes = () => LS.set('mixes', mixes);
{ // starter mixes added in later versions reach people who already have mixes, once (a deleted one stays deleted)
  const given = new Set(LS.get('starters', Array.isArray(stored) ? FIRST_STARTERS : []));
  let added = false;
  for (const m of STARTER) if (!given.has(m.id)) { given.add(m.id); if (!mixes.some((x) => x.id === m.id)) { mixes.push(cleanMix(m)); added = true; } }
  LS.set('starters', [...given]);
  if (added) saveMixes();
}
const newId = () => 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);

/* ---------- player state ---------- */
const au = $('#au'), pre = new Audio();
pre.preload = 'auto'; pre.muted = true;
const S = { mix: null, eng: null, hist: [], hi: -1, cur: null, preview: null, urls: [], src: 0, want: false, ended: false, err: false, fails: 0, switching: false, status: 'Ready', sleep: 0, sleepAt: 0 };
let wd = 0;
const last = LS.get('last', null);
if (last && last.mix && SURAH[last.s - 1]) S.preview = { s: last.s, a: clamp(last.a | 0, 0, COUNT[last.s - 1]), rec: REC[last.rec] ? last.rec : set.rec, name: String(last.mix.name || '') };

const engOpts = () => ({ basmala: set.basm, rec: () => set.rec });
function startMix(mix, resume) {
  mix = cleanMix(mix);
  if (!mix || !mix.items.length) { toast('This mix is empty'); return; }
  S.mix = mix; S.eng = new Engine(mix, engOpts()); S.hist = []; S.hi = -1; S.ended = false; S.err = false; S.fails = 0; S.preview = null;
  if (resume) S.eng.restore(resume.st, resume.s, resume.a, resume.rec);
  S.want = true; nudge(false);
  forward();
  renderPresets(); if (curView === 'vMix') renderMixes();
}
function resumeLast() {
  if (!last || !last.mix) return false;
  const m = cleanMix(last.mix);
  if (!m || !m.items.length) return false;
  const saved = mixes.find((x) => x.id === m.id);
  startMix(saved || m, { st: last.st, s: last.s, a: last.a, rec: last.rec });
  return true;
}
function forward() {
  let t;
  if (S.hi < S.hist.length - 1) t = S.hist[++S.hi];
  else {
    t = S.eng && S.eng.next();
    if (!t) { finish(); return; }
    S.hist.push(t);
    if (S.hist.length > 400) S.hist.splice(0, 100);
    S.hi = S.hist.length - 1;
  }
  playTrack(t);
}
function back() {
  if (!S.cur) return;
  if (au.currentTime > 3 || S.hi <= 0) { au.currentTime = 0; if (!S.want) toggle(); return; }
  S.hi--; S.want = true; playTrack(S.hist[S.hi]);
}
function skip() {
  if (!S.eng) return;
  S.hist.length = S.hi + 1;            // leave any Prev history and carry on from the engine
  S.eng.skipItem(); S.want = true; forward();
}
function finish() {
  S.want = false; S.ended = true; au.pause(); clearTimeout(wd);
  setStatus('Finished'); toast(`${S.mix ? S.mix.name : 'Mix'}: finished`); ui();
}
function playTrack(t) {
  S.cur = t; S.urls = sources(t, set.lite); S.src = 0; S.err = false;
  load();
  LS.set('last', { mix: S.mix, st: S.eng.save(), s: t.s, a: t.a, rec: t.rec });
  prefetch(); ui(); renderAyah(); markRead(true); mediaMeta();
}
function load() {
  clearTimeout(wd);
  S.switching = true;
  au.src = S.urls[S.src];
  au.volume = set.vol;
  setStatus('Loading');
  if (S.want) playAu();
  wd = setTimeout(() => { if (S.want && au.readyState < 2) onErr(); }, 15000);   // stuck: try the next source
}
function playAu() {
  const p = au.play();
  if (p && p.catch) p.catch((e) => {
    if (e && e.name === 'NotAllowedError') { S.want = false; S.switching = false; setStatus('Tap play'); nudge(true); ui(); }
  });
}
function prefetch() {                  // warm the cache with the next ayah so the switch is quick
  const nt = S.hi < S.hist.length - 1 ? S.hist[S.hi + 1] : S.eng && S.eng.peek();
  if (!nt) return;
  const u = sources(nt, set.lite)[0];
  if (pre.getAttribute('src') !== u) { pre.src = u; try { pre.load(); } catch (e) {} }
}
function onErr() {
  clearTimeout(wd);
  if (!S.cur || !au.getAttribute('src')) return;
  if (S.src < S.urls.length - 1) { S.src++; setStatus('Trying another source'); load(); return; }
  S.fails++;
  if (S.fails >= 4) {
    S.want = false; S.switching = false; S.err = true; setStatus('No connection'); ui();
    toast("Can't reach the recitation server. Check your connection, then press play.");
    return;
  }
  toast(`${trackName(S.cur)} didn't load: skipped`);
  forward();
}
function pause() { S.want = false; au.pause(); setStatus('Paused'); ui(); }
function toggle() {
  if (S.want) { pause(); return; }
  nudge(false);
  if (!S.eng) { if (!resumeLast()) startMix(mixes[0] || STARTER[0]); return; }
  if (S.ended) { startMix(S.mix); return; }
  S.want = true;
  if (S.err) { S.fails = 0; playTrack(S.cur); return; }
  if (S.cur && au.getAttribute('src') && !au.ended) { playAu(); setStatus('Playing'); } else forward();
  ui();
}
au.addEventListener('playing', () => { S.switching = false; S.fails = 0; clearTimeout(wd); setStatus('Playing'); ui(); });
au.addEventListener('waiting', () => { if (S.want) setStatus('Loading'); });
au.addEventListener('error', onErr);
au.addEventListener('ended', () => {
  if (S.sleep === 's' && S.cur && S.cur.a > 0 && S.cur.a === S.cur.segEnd) {
    S.sleep = 0; S.want = false; setStatus('Sleep: end of surah'); ui(); return;
  }
  if (S.want) forward();
});
au.addEventListener('pause', () => {       // paused by the phone (a call, another app, headphones out)
  if (S.switching || au.ended || !S.want) return;
  S.want = false; setStatus('Paused'); ui();
});
au.addEventListener('timeupdate', sleepCheck);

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
const trackName = (t) => (t.a ? `${sName(t.s)} ${t.s}:${t.a}` : `${sName(t.s)} · Basmala`);
async function renderAyah() {
  const t = S.cur || S.preview, boxes = [$('#mushaf'), $('#mushaf2')];
  if (!t) { boxes.forEach((b) => (b.innerHTML = '<p class="empty-hint">Tap a preset below, or press play.</p>')); return; }
  const [d, f] = await Promise.all([text(t.s), t.a === 0 ? text(1) : null]);
  if ((S.cur || S.preview) !== t) return;
  const head = `<div class="mhead"><span>${esc(sName(t.s))} ${t.a ? t.s + ':' + t.a : '· Basmala'}</span><b>${SAJ.has(t.s + ':' + t.a) ? '۩ Sajdah' : ''}</b></div>`;
  let body;
  if (t.a === 0) body = `<p class="ar" lang="ar">${esc(BASMALA)}</p>${trHtml(f, 0)}`;
  else if (d) body = `<p class="ar" lang="ar">${esc(d.ar[t.a - 1])} <span class="n">۝${arNum(t.a)}</span></p>${trHtml(d, t.a - 1)}`;
  else body = '<p class="empty-hint">The text needs a connection the first time a surah is opened.</p>';
  boxes.forEach((b) => (b.innerHTML = head + body));
}

/* ---------- LCD ---------- */
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcfgd', '-': 'g', ' ': '' };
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
  const t = S.cur || S.preview, n = t ? COUNT[t.s - 1] : 114, pad = 10, span = W - 2 * pad;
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
  needle.style.left = (t ? x(Math.max(1, t.a)) : x(1)) + 'px';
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
  const p = S.eng && S.eng.progress(), sl = sleepText();
  $('#lInfo').textContent = [p && p.items > 1 ? `Item ${(p.item | 0) + 1}/${p.items}` : '', sl].filter(Boolean).join(' · ');
  $('#sleepLbl').textContent = S.sleep === 's' ? 'Surah' : S.sleep ? S.sleep + 'm' : 'Sleep';
}
const presetNo = (m) => { const i = m ? mixes.findIndex((x) => x.id === m.id) : -1; return i >= 0 && i < 8 ? `P${i + 1} ` : ''; };
function ui() {
  const t = S.cur || S.preview, m = S.mix;
  $('#lcd').classList.toggle('idle', !S.want);
  $('#lamp').classList.toggle('on', S.want);
  $('#lMix').textContent = m ? presetNo(m) + m.name : S.preview ? 'Resume ' + S.preview.name : 'No mix';
  if (t) {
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
  $('#kLang').setAttribute('aria-label', 'Translation: ' + { so: 'Somali', en: 'English', both: 'Somali and English', off: 'Arabic only' }[set.lang]);
  $('#kSleep').classList.toggle('lit', !!S.sleep);
  $('#kSleep').setAttribute('aria-label', 'Sleep timer: ' + (sleepText() || 'off'));
  $('#lStatT').textContent = S.status;
  lcdInfo(); drawDial(); dock();
  $$('#presets .pre').forEach((b) => b.classList.toggle('cur', !!m && mixes[+b.dataset.i] && mixes[+b.dataset.i].id === m.id));
}
function dock() {
  const t = S.cur || S.preview;
  $('#dock').hidden = curView === 'vPlay' || !t;
  if (!t) return;
  $('#dName').textContent = trackName(t);
  const r = REC[t.rec];
  $('#dSub').textContent = [r ? r.name : '', S.status].filter(Boolean).join(' · ');
}
function nudge(on) { $$('.js-play').forEach((b) => b.classList.toggle('nudge', on)); }

/* ---------- lock screen and headset controls ---------- */
function mediaMeta() {
  if (!('mediaSession' in navigator) || !S.cur) return;
  const t = S.cur, r = REC[t.rec];
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: trackName(t), artist: r ? r.name : 'Tilawa', album: 'Tilawa · ' + (S.mix ? S.mix.name : ''),
      artwork: [{ src: new URL('icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }],
    });
  } catch (e) {}
}
if ('mediaSession' in navigator) {
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) {} };
  h('play', () => { if (!S.want) toggle(); });
  h('pause', () => { if (S.want) pause(); });
  h('stop', () => { if (S.want) pause(); });
  h('nexttrack', () => { if (S.eng) { S.want = true; forward(); } });
  h('previoustrack', back);
}
const syncSession = () => { try { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = S.want ? 'playing' : 'paused'; } catch (e) {} };

/* ---------- presets and the keys ---------- */
function renderPresets() {
  $('#presets').innerHTML = Array.from({ length: 8 }, (_, i) => {
    const m = mixes[i];
    return m
      ? `<button class="key pre" data-i="${i}" aria-label="Preset ${i + 1}: ${esc(m.name)}"><span class="n">P${i + 1}</span><span class="nm">${esc(m.name)}</span><i></i></button>`
      : `<button class="key pre empty" data-i="${i}" aria-label="Preset ${i + 1} is empty: make a mix"><span class="n">P${i + 1}</span><span class="nm">New mix</span><i></i></button>`;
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
$('#next').addEventListener('click', () => { if (!S.eng) { toggle(); return; } S.want = true; forward(); });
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
  if (S.eng) S.eng.setOrder(o);
  prefetch();
  toast('Order: ' + ORDER_SHORT[o] + (S.mix.items.length < 2 ? ' (needs 2 or more items)' : ''));
  ui();
});
$('#kLoop').addEventListener('click', () => {
  let v;
  if (!updateMix((m) => { if (v === undefined) v = !m.loop; m.loop = v; })) return;
  if (S.eng) S.eng.setLoop(v);
  if (v && S.ended) S.ended = false;
  prefetch();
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
$('#home').addEventListener('click', () => { const t = S.cur || S.preview; if (t) { R.s = t.s; show('vRead'); } else toast('Pick a preset to start'); });
const vol = $('#vol');
{
  au.volume = 0.5;
  const canVol = Math.abs(au.volume - 0.5) < 0.01;   // phones that only use their own volume buttons ignore this
  au.volume = set.vol;
  $('#volrow').hidden = !canVol;
  vol.value = set.vol; vol.style.setProperty('--p', set.vol * 100 + '%');
  vol.addEventListener('input', () => { set.vol = +vol.value; au.volume = set.vol; vol.style.setProperty('--p', set.vol * 100 + '%'); saveSet(); ui(); });
}

/* ---------- sheets ---------- */
let lastFocus = null;
function openSheet(id) { lastFocus = document.activeElement; const s = $('#' + id); s.hidden = false; const f = s.querySelector('.js-close'); if (f) f.focus(); }
function closeSheet(s) { s.hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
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
function renderRecs() {
  const row = (id, name, sub) => `<li><label><input type="radio" name="rec" value="${id}"${set.rec === id ? ' checked' : ''}><span><b>${esc(name)}</b><small>${esc(sub)}</small></span></label></li>`;
  $('#recList').innerHTML = row('rot', 'A different reciter each time', 'Changes with every surah or passage') + RECITERS.map((r) => row(r[0], r[1], r[2])).join('');
  $('#optLite').checked = set.lite; $('#optBasm').checked = set.basm;
}
$('#kRec').addEventListener('click', () => { renderRecs(); openSheet('shRec'); const c = $('#recList input:checked'); if (c) c.closest('li').scrollIntoView({ block: 'center' }); });
$('#recList').addEventListener('change', (e) => {
  set.rec = e.target.value; saveSet();
  toast(set.rec === 'rot' ? 'A different reciter each time' : 'Reciter: ' + REC[set.rec].name + ' (from the next surah or item)');
  ui();
});
$('#optLite').addEventListener('change', (e) => { set.lite = e.target.checked; saveSet(); });
$('#optBasm').addEventListener('change', (e) => { set.basm = e.target.checked; saveSet(); if (S.eng) S.eng.basmala = set.basm; });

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
  if (v === 'vRead') { if (S.cur && set.follow && R.s !== S.cur.s && !R.pinned) R.s = S.cur.s; R.pinned = false; renderRead(); }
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
    $('#sList').innerHTML = rows.map((r) => `<li class="row${S.cur && juzOf(S.cur.s, Math.max(1, S.cur.a)) === r.j ? ' on' : ''}"><button class="hit" data-juz="${r.j}"><span class="badge">${r.j}</span><span class="tx"><b>Juz ${r.j}</b><small>Starts at ${esc(sName(r.s))} ${r.s}:${r.a}</small></span></button></li>`).join('');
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
  $('#sList').innerHTML = rows.map(({ s, x }) => `<li class="row${s === cur ? ' on' : ''}"><button class="hit" data-play="${s}" aria-label="Play ${esc(x[0])}"><span class="badge">${s}</span><span class="tx"><b>${esc(x[0])}</b><small>${esc(x[2])} · ${x[4]} ayahs · ${x[5] === 'M' ? 'Makki' : 'Madani'}</small></span><span class="arn" lang="ar">${esc(x[3])}</span></button><button class="ib" data-add="${s}" aria-label="Add ${esc(x[0])} to a mix"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></li>`).join('') || '<li class="hint">No surah matches that. Try a number from 1 to 114.</li>';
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
  $('#mList').innerHTML = mixes.map((m, i) => `<li class="row${S.mix && S.mix.id === m.id ? ' on' : ''}"><button class="hit" data-i="${i}" aria-label="Play ${esc(m.name)}"><span class="badge">${i < 8 ? 'P' + (i + 1) : '·'}</span><span class="tx"><b>${esc(m.name)}</b><small>${esc(mixSummary(m))}</small></span></button>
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
$('#kInfo').addEventListener('click', () => { $('#bkText').value = JSON.stringify(mixes); openSheet('shInfo'); });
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
  for (const m of add) { if (mixes.some((x) => x.id === m.id)) m.id = newId(); mixes.push(m); n++; }
  saveMixes(); renderPresets(); renderMixes(); toast(n ? `Added ${n} mix${n > 1 ? 'es' : ''}` : 'No mixes found in that code');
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
if (/[?&]test=1\b/.test(location.search)) window.__tl = { S, mixes, set };
}
