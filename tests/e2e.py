"""End-to-end test in headless Chromium with simulated recitation servers.

Every request to EveryAyah or the Al Quran Cloud CDN gets one of the short MP3s in tests/fixtures, and each
scenario decides whether that server allows downloading ahead (CORS) or not, the way a real server would.

Usage: python3 tests/e2e.py <base-url> <screenshot-dir>
       (serve the app folder first, e.g. python3 -m http.server 8765 --bind 127.0.0.1)"""
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote
from playwright.sync_api import sync_playwright

BASE, SHOTS = sys.argv[1].rstrip('/'), Path(sys.argv[2])
SHOTS.mkdir(parents=True, exist_ok=True)
FX = Path(__file__).parent / 'fixtures'
TONES = [(FX / f).read_bytes() for f in ('a.mp3', 'b.mp3', 'c.mp3')]
NOMINAL = [0.6, 0.75, 0.9]
asked, problems = [], []
passed = 0
policy = {'cors': {'everyayah.com': True, 'cdn.islamic.network': True, 'server16.mp3quran.net': True}, 'fail': [], 'resized': False}
AUDIO = re.compile(r'https://(everyayah\.com|cdn\.islamic\.network|server16\.mp3quran\.net)/.*')
WHOLE = json.loads(re.search(r'var WHOLE = (\{.*?\]\}\});', (FX.parent.parent / 'whole.js').read_text(), re.S).group(1))
FRAMES = (FX / 'surah-frames.mp3').read_bytes()
slices = []                              # byte ranges the page's own code asked for (downloading ahead)


def surah_route(route, hdr):
    """A server like mp3quran.net: one 128 kbps file per surah, of the real size, cover picture first, served in pieces."""
    s = int(re.search(r'/(\d{3})\.mp3', route.request.url).group(1))
    w = WHOLE['sufi']
    size, head = w['size'][s - 1] + (5000 if policy['resized'] else 0), w['head'][s - 1]
    m = re.match(r'bytes=(\d+)-(\d*)', route.request.headers.get('range', ''))
    a, b = (int(m.group(1)), int(m.group(2)) if m.group(2) else size - 1) if m else (0, size - 1)
    if route.request.resource_type == 'fetch':
        slices.append((s, a, b))
    b = min(b, size - 1, a + 3_000_000)
    n = head - 10
    tag = b'ID3\x04\x00\x00' + bytes([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127])
    out = bytearray()
    if a < head:
        out += (tag + bytes(n))[a:min(b + 1, head)]
    at = max(a, head) - head
    left = b + 1 - a - len(out)
    k = at % len(FRAMES)
    out += (FRAMES * (left // len(FRAMES) + 2))[k:k + left]
    hdr = {**hdr, 'Content-Range': f'bytes {a}-{b}/{size}', 'Access-Control-Expose-Headers': 'Content-Range'}
    route.fulfill(status=206 if m else 200, body=bytes(out), headers=hdr)


def check(cond, what):
    global passed
    if cond:
        passed += 1
        print('  ok  ', what)
    else:
        problems.append(what)
        print('  FAIL', what)


def ayah_of(url):
    m = re.search(r'/(\d{3})(\d{3})\.mp3', url)
    if m:
        return int(m.group(2))
    m = re.search(r'/(\d+)\.mp3', url)
    return int(m.group(1)) if m else 0


def audio_route(route):
    url = route.request.url
    asked.append(url)
    host = urlparse(url).hostname
    hdr = {'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes'}
    if policy['cors'].get(host):
        hdr['Access-Control-Allow-Origin'] = '*'
    elif route.request.resource_type == 'fetch':
        route.abort('accessdenied')      # a server without CORS: the page's fetch fails, the way a blocked one does
        return
    if any(re.search(p, url) for p in policy['fail']):
        route.fulfill(status=404, body='not found', headers=hdr)
    elif 'mp3quran' in host:
        surah_route(route, hdr)
    else:
        route.fulfill(status=200, body=TONES[ayah_of(url) % 3], headers=hdr)


gc_hits = []


def gc_route(route):
    gc_hits.append(route.request.url)
    route.fulfill(status=200, body='', headers={'Content-Type': 'text/plain'})


# someone who has starred eight of the ready-made mixes, so P1 is As-Saffat ⇄ Qaf (a new visitor has none: scenario 20)
F8 = ['saffat-qaf', 'rand-ayah', 'rand-passage', 'rand-surah', 'amma', 'kursi', 'mulk-sajdah', 'yasin-rahman']


def star(ctx, ids):
    ctx.add_init_script("if (location.protocol.startsWith('http') && !localStorage.getItem('tl.favs')) localStorage.setItem('tl.favs', " + json.dumps(json.dumps(ids)) + ")")


def page(br, w=390, h=844, mobile=True, query='?test=1', gpc=False, favs=F8, ua=None, bars='on'):
    ctx = br.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, is_mobile=mobile, has_touch=mobile, user_agent=ua)
    ctx.route(AUDIO, audio_route)
    ctx.route(re.compile(r'https://[^/]*goatcounter\.com/.*'), gc_route)
    if favs is not None:
        star(ctx, favs)
    if bars:                             # the reading menus always on show, so one tap plays an ayah (by touch they hide by themselves: scenario 21)
        ctx.add_init_script("if (location.protocol.startsWith('http') && !localStorage.getItem('tl.set')) localStorage.setItem('tl.set', JSON.stringify({ bars: '" + bars + "' }))")
    if gpc:
        ctx.add_init_script("Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true })")
    pg = ctx.new_page()
    pg.errors = []
    pg.on('console', lambda m: pg.errors.append((m.text, (m.location or {}).get('url', ''))) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: pg.errors.append((str(e), 'pageerror')))
    pg.goto(BASE + '/' + query)
    pg.wait_for_function('window.__tl')
    pg.wait_for_timeout(300)
    return ctx, pg


def tracks(pg, since=0):
    return [x for x in pg.evaluate('window.__tl.log')[since:] if not x.startswith('src:')]


def srcs(pg, since=0):
    return [x for x in pg.evaluate('window.__tl.log')[since:] if x.startswith('src:')]


def cur(pg):
    return pg.evaluate('(() => { const t = window.__tl.S.cur; return t ? (t.d ? "d" + t.d : t.s + ":" + t.a) : null })()')


def wait(pg, js, timeout=20, what=''):
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate(js):
            return True
        time.sleep(0.05)
    print('    (timed out waiting for', what or js, ')')
    return False


def wait_cur(pg, want, timeout=20):
    return wait(pg, f'(() => {{ const t = window.__tl.S.cur; return !!t && (t.d ? "d" + t.d : t.s + ":" + t.a) === {json.dumps(want)} }})()', timeout, want)


def mark(pg):
    return len(pg.evaluate('window.__tl.log'))


def no_repeats(seq):
    return all(seq[i] != seq[i + 1] for i in range(len(seq) - 1))


def ayah_order(seq):
    nums = [int(x.split(':')[1]) for x in seq if ':' in x]
    return nums == sorted(nums)


with sync_playwright() as p:
    br = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])

    print('1. Servers allow downloading ahead: ayahs are joined, the sound never stops between them')
    ctx, pg = page(br)
    pg.evaluate("window.__tl.set.lite = true")          # smaller chunks (12 ayahs), so the test reaches a chunk boundary sooner
    check(pg.locator('#kRuq').is_visible(), 'RUQYAH key on the player')
    pg.screenshot(path=str(SHOTS / '01-idle.png'))
    m0 = mark(pg)
    pg.locator('#presets .pre').first.click()            # As-Saffat ⇄ Qaf
    wait(pg, "window.__tl.log.some(x => x.startsWith('src:blob'))", 15, 'first joined chunk')
    end = time.time() + 30
    seen = {}
    while time.time() < end:
        c = cur(pg)
        if c and c not in seen:
            seen[c] = time.time()
        if '37:15' in seen:
            break
        time.sleep(0.03)
    seq = tracks(pg, m0)
    check(seq[:4] == ['37:0', '37:1', '37:2', '37:3'], f'basmala, then 37:1, 37:2… ({seq[:5]})')
    check(no_repeats(seq) and ayah_order(seq), 'ayahs only move forward: nothing replays')
    s = srcs(pg, m0)
    check(s and s[0] == 'src:direct' and any(x.startswith('src:blob') for x in s), f'starts at once by streaming, then plays joined chunks ({s})')
    check(len(s) <= 3, f'16 ayahs played with {len(s)} file switches')
    check('37:14' in seen, 'crossed from one joined chunk into the next (loop wrap handled)')
    if '37:2' in seen and '37:12' in seen:
        el = seen['37:12'] - seen['37:2']
        want = sum(NOMINAL[a % 3] for a in range(2, 12))
        check(abs(el - want) < 0.9, f'37:2 → 37:12 took {el:.2f}s for {want:.2f}s of audio: no gaps')
    check(pg.evaluate('window.__tl.au.loop') is True, 'the audio element always loops (never a natural end)')
    check(pg.evaluate('window.__tl.hostOk["everyayah.com"]') is True, 'EveryAyah used for downloading ahead')
    ar = pg.locator('#mushaf .ar').inner_text()
    check(re.search('[؀-ۿ]', ar) is not None and len(pg.locator('#mushaf .tr').inner_text()) > 5, 'Arabic and Somali text follow the ayah')
    pg.screenshot(path=str(SHOTS / '02-playing.png'))

    print('2. Next, Prev and Skip inside a joined chunk, and live order change')
    m1 = mark(pg)
    before = cur(pg)
    a0 = int(before.split(':')[1])
    pg.locator('#next').click(); wait_cur(pg, f'37:{a0 + 1}', 5)
    check(cur(pg) == f'37:{a0 + 1}', f'Next: {before} → 37:{a0 + 1}')
    check(all(x.startswith('src:blob') for x in srcs(pg, m1)), 'Next inside a chunk just moves the position')
    pg.locator('#prev').click(); wait_cur(pg, before, 5)
    check(cur(pg) == before, 'Prev goes back one ayah')
    pg.locator('#skip').click(); wait_cur(pg, '50:0', 10)
    check(cur(pg) == '50:0', 'Skip jumps to Qaf (basmala first)')
    hi = pg.evaluate('window.__tl.S.hi')
    pg.locator('#skip').click()
    wait(pg, f'window.__tl.S.hi > {hi} && window.__tl.S.cur.s === 50 && window.__tl.S.cur.a === 0', 10)
    check(cur(pg) == '50:0' and pg.evaluate('window.__tl.S.hi') > hi, 'Skip again: Qaf again (the "both ways" round)')
    pg.locator('#order').click()                          # both → shuffle
    check(pg.evaluate('window.__tl.S.mix.order') == 'shuf', 'Order key: shuffle')
    for _ in range(3):
        pg.locator('#order').click()
    check(pg.evaluate('window.__tl.mixesNow[0].order') == 'both', 'Order back to both ways, and saved')
    pg.locator('#kLang').click(); pg.wait_for_timeout(200)
    check(pg.locator('#mushaf .tr[lang=en]').count() == 1, 'Text key: English')
    for _ in range(3):
        pg.locator('#kLang').click()
    ctx.close()

    print('3. EveryAyah blocks downloading ahead, the CDN allows it: the CDN copy is joined instead')
    policy['cors'] = {'everyayah.com': False, 'cdn.islamic.network': True, 'server16.mp3quran.net': True}
    ctx, pg = page(br)
    n0 = len(asked)
    m0 = mark(pg)
    pg.evaluate("window.__tl.startMix({ id: 't3', name: 'T3', items: [{ k: 'r', s: 36, a: 1, b: 9 }] })")
    wait_cur(pg, '36:6', 20)
    seq = tracks(pg, m0)
    check(seq[:3] == ['36:0', '36:1', '36:2'] and no_repeats(seq), f'plays in order ({seq})')
    check(pg.evaluate('window.__tl.hostOk["everyayah.com"]') is False and pg.evaluate('window.__tl.hostOk["cdn.islamic.network"]') is True, 'learned which server allows it')
    check(any('cdn.islamic.network/quran/audio/128/ar.alafasy/' in u for u in asked[n0:]), 'downloads from the CDN')
    check(any(x.startswith('src:blob') for x in srcs(pg, m0)), 'and joins them')
    errs = [e for e in pg.errors if 'everyayah' not in (e[0] + e[1]) and 'CORS' not in e[0] and 'Failed to fetch' not in e[0]]
    check(not errs, 'no other errors' + (': ' + str(errs[:2]) if errs else ''))
    ctx.close()

    print('4. No server allows it: each ayah streams, and the switch still happens at the loop (lock-screen safe)')
    policy['cors'] = {'everyayah.com': False, 'cdn.islamic.network': False, 'server16.mp3quran.net': True}
    ctx, pg = page(br)
    m0 = mark(pg)
    pg.evaluate("window.__tl.startMix({ id: 't4', name: 'T4', items: [{ k: 'r', s: 112, a: 1, b: 4 }, { k: 's', s: 113 }] })")
    wait_cur(pg, '113:2', 25)
    seq = tracks(pg, m0)
    check(seq[:7] == ['112:0', '112:1', '112:2', '112:3', '112:4', '113:0', '113:1'], f'every ayah in order ({seq[:8]})')
    check(no_repeats(seq), 'nothing replays at the loop point')
    check(set(srcs(pg, m0)) == {'src:direct'}, 'streams each ayah')
    check(pg.evaluate('window.__tl.au.loop') is True, 'loop stays on')
    ctx.close()

    print('5. A missing file falls back to the next source; an ayah missing everywhere is skipped')
    policy['cors'] = {'everyayah.com': True, 'cdn.islamic.network': True, 'server16.mp3quran.net': True}
    before55 = 4901                                         # ayahs before Ar-Rahman (TL.globalNo(55, 1) - 1)
    policy['fail'] = [r'Alafasy_128kbps/055004', r'Alafasy_64kbps/055004', r'Alafasy_(128|64)kbps/055005', r'cdn\.islamic\.network/quran/audio/\d+/ar\.alafasy/' + str(before55 + 5) + r'\.mp3']
    ctx, pg = page(br)
    n0 = len(asked)
    m0 = mark(pg)
    pg.evaluate("window.__tl.startMix({ id: 't5', name: 'T5', items: [{ k: 'r', s: 55, a: 1, b: 9 }] })")
    wait_cur(pg, '55:7', 25)
    seq = tracks(pg, m0)
    check('55:4' in seq and '55:6' in seq, f'55:4 came from the CDN copy ({seq})')
    check(pg.evaluate('window.__tl.S.fails') == 0 and seq.index('55:6') == seq.index('55:5') + 1, '55:5, missing everywhere, was tried on every source and skipped')
    check(any(f'ar.alafasy/{before55 + 4}.mp3' in u for u in asked[n0:]), 'the CDN was asked for the missing file')
    check(cur(pg) and int(cur(pg).split(':')[1]) >= 7, 'playback went on past the ayah missing everywhere')
    policy['fail'] = []
    ctx.close()

    print('6. Sleep at the end of the surah')
    ctx, pg = page(br)
    m0 = mark(pg)
    pg.evaluate("window.__tl.startMix({ id: 't6', name: 'T6', items: [{ k: 's', s: 112 }, { k: 's', s: 113 }] })")
    for _ in range(5):
        pg.locator('#kSleep').click()
    check(pg.locator('#sleepLbl').inner_text().lower() == 'surah', 'Sleep: end of surah')
    wait(pg, "window.__tl.S.status === 'Sleep: end of surah'", 25, 'sleep')
    check(pg.evaluate('window.__tl.S.want') is False and pg.evaluate('window.__tl.au.paused') is True, 'stopped after Al-Ikhlas')
    t6 = tracks(pg, m0)
    check('112:4' in t6 and '113:1' not in t6, f'stopped at the surah boundary ({t6[-3:]})')
    pg.locator('#play').click()
    wait(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 113 && t.a >= 1 })()', 10)
    check((cur(pg) or '').startswith('113:'), 'Play carries on with Al-Falaq')
    pg.locator('#play').click()
    ctx.close()

    print('7. RUQYAH key: plays at once, ayahs then authentic duas')
    ctx, pg = page(br)
    m0 = mark(pg)
    pg.locator('#kRuq').click()
    wait_cur(pg, '1:2', 10)
    check(tracks(pg, m0)[:2] == ['1:1', '1:2'], 'starts with Al-Fatiha, no choices needed')
    check(pg.evaluate('window.__tl.S.mix.id') == 'ruqyah-player' and pg.evaluate('window.__tl.S.mix.loop') is True, 'Ruqyah program on loop')
    ref = pg.locator('#mushaf .ref').inner_text()
    check('Sunnah' in ref and 'Bukhari' in ref, f'shows why Al-Fatiha is there ({ref})')
    check('lit' in (pg.locator('#kRuq').get_attribute('class') or ''), 'RUQYAH key lights up')
    parts = pg.evaluate("RUQYAH_PARTS.map(p => [p[0].k, p[1], p[4] || 0, p[0].s || 0, p[0].a || 0, p[0].b || 0])")
    n_ayah = sum(1 for p in parts if p[0] != 'd')
    n_info = sum(1 for p in parts if not p[2])
    kinds = {p[1] for p in parts}
    check(kinds == {'Sunnah', 'Narration', 'Scholars', 'Dua'}, f'every part is labelled Sunnah, Narration (weak chain), Scholars or Dua ({sorted(kinds)})')
    sunnah = {(p[3], p[4], p[5]) for p in parts if p[1] == 'Sunnah'}
    check({(1, 0, 0), (2, 255, 255), (2, 285, 286), (109, 0, 0), (112, 0, 0), (113, 0, 0), (114, 0, 0)} == sunnah, 'Sunnah parts: Al-Fatiha, Ayat al-Kursi, 2:285-286, Al-Kafirun, the three Quls')
    check(sum(1 for p in parts if p[3] in (112, 113, 114)) == 9, 'Al-Ikhlas, Al-Falaq and An-Nas play three times')
    check(any(p[3] == 7 and p[4] == 106 and p[5] == 122 for p in parts) and any(p[3] == 10 and p[4] == 79 for p in parts) and any(p[3] == 20 and p[4] == 65 for p in parts), 'sihr ayahs as Ibn Baz lists them: 7:106-122, 10:79-82, 20:65-69')
    pg.locator('#skip').click(); wait_cur(pg, '2:1', 5)
    ref2 = pg.locator('#mushaf .ref').inner_text()
    check('Abu Layla' in ref2 and 'weak' in ref2 and 'Ibn Majah 3549' in ref2, f'a part from the weak narration says so ({ref2[:70]}…)')
    for _ in range(n_ayah - 1):
        pg.locator('#skip').click()
        pg.wait_for_timeout(60)
    wait_cur(pg, 'd86', 10)
    check(cur(pg) == 'd86', f'after the {n_ayah} ayah parts come the duas')
    pg.wait_for_timeout(400)
    check('بِسْمِ اللَّهِ الَّذِي لاَ يَضُرُّ' in pg.locator('#mushaf .ar').inner_text(), 'dua shown in Arabic')
    check('abu dawud' in pg.locator('#mushaf .rsrc').inner_text().lower(), 'with its source')
    check('In the name of Allah' in pg.locator('#mushaf .tr').inner_text(), 'and its meaning')
    src = pg.evaluate('window.__tl.au.currentSrc')
    check('/dua/86.mp3' in src or src.startswith('blob:'), f'plays the bundled recording ({src[:40]})')
    wait(pg, "!window.__tl.au.paused && window.__tl.au.currentTime > 0.3", 10)
    check(pg.evaluate('window.__tl.au.currentTime') > 0.3, 'the recording is playing')
    pg.screenshot(path=str(SHOTS / '03-ruqyah-dua.png'))
    pg.locator('#next').click(); wait_cur(pg, 'd97', 5)
    check(cur(pg) == 'd97', 'Next: the next dua')
    pg.locator('#kRuq').click()
    check(pg.evaluate('window.__tl.S.want') is False, 'RUQYAH again pauses')
    pg.locator('#kInfo').click()
    check(pg.locator('#ruqInfo li').count() == n_info, f'Info lists all {n_info} parts once, with sources')
    info = pg.locator('#ruqInfo').inner_text()
    check('From the hadith of Abu Layla' in info and 'Muslim 780' in info and 'Ibn Baz' in info, 'Info explains the weak narration, the scholars\' ayahs and Al-Baqarah for the home')
    pg.screenshot(path=str(SHOTS / '04-ruqyah-info.png'), full_page=True)
    pg.locator('#shInfo .js-close').click()
    ctx.close()

    print('8. Carry on after closing the app; Read view follows')
    ctx, pg = page(br)
    pg.evaluate("window.__tl.startMix({ id: 't8', name: 'T8', items: [{ k: 's', s: 18 }] })")
    wait_cur(pg, '18:3', 10)
    pg.locator('#play').click()
    stopped = cur(pg)
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    check('carry on' in pg.locator('#lName').inner_text().lower(), 'LCD offers to carry on')
    pg.locator('#play').click()
    wait(pg, '!!window.__tl.S.cur', 5)
    check(cur(pg) == stopped, f'carries on at {stopped} ({cur(pg)})')
    pg.locator('.nav[data-v=vRead]').click()
    pg.wait_for_selector('.mp[data-p="293"] .ay i')
    check(pg.locator('.mp[data-p="293"] .ay.on').count() == 1, 'Read view opens at the printed page (293) and marks the ayah playing')
    pg.locator('#play').evaluate('e => window.__tl.S.want && e.click()')
    pg.locator('.mp[data-p="293"] .ay[data-s="18"][data-a="2"] i').first.click()
    wait_cur(pg, '18:2', 8)
    check('18:2' in tracks(pg), 'tap an ayah to play from there')
    pg.screenshot(path=str(SHOTS / '05-read.png'))
    pg.locator('.nav[data-v=vPlay]').click()
    pg.locator('#play').click()
    ctx.close()

    print('9. Mix editor, layout')
    ctx, pg = page(br)
    pg.locator('.nav[data-v=vMix]').click()
    pg.locator('#newMix').click()
    pg.locator('#mxName').fill('Saffat · Qaf · Mulk')
    for sv in ('37', '50', '67'):
        pg.select_option('#aS', sv); pg.locator('#aGo').click()
    check('As-Saffat → Qaf → Al-Mulk' in pg.locator('#mxOrderHint').inner_text(), 'editor: As-Saffat → Qaf → Al-Mulk')
    m0 = mark(pg)
    pg.locator('#mxPlay').click()
    wait_cur(pg, '37:1', 10)
    check(tracks(pg, m0)[:2] == ['37:0', '37:1'], 'plays the new mix')
    pg.locator('.nav[data-v=vPlay]').click()
    pg.locator('#skip').click(); wait_cur(pg, '50:0', 8)
    pg.locator('#skip').click(); wait_cur(pg, '67:0', 8)
    check(cur(pg) == '67:0', 'then Qaf, then Al-Mulk')
    pg.locator('#play').click()
    for v in ('vPlay', 'vSurah', 'vMix', 'vRead'):
        pg.locator(f'.nav[data-v={v}]').click(); pg.wait_for_timeout(150)
        w = pg.evaluate(f"(() => {{ const v = document.getElementById('{v}'); return [v.scrollWidth, v.clientWidth]; }})()")
        check(w[0] <= w[1] + 1, f'{v}: fits the screen')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()

    print('10. Change reciter mid-play: Alafasy → Muhammad Ayyub, from the ayah playing now')
    policy['cors'] = {'everyayah.com': True, 'cdn.islamic.network': True, 'server16.mp3quran.net': True}
    ctx, pg = page(br)
    check(pg.locator('#volrow').is_visible(), 'volume slider shown where the browser obeys it (Android, computers)')
    check(pg.locator('#kRec').inner_text().strip() == 'QARI' and pg.locator('#kRec svg.chev').count() == 1, 'the reciter key reads QARI, with a selector arrow')
    m0 = mark(pg)
    pg.locator('#presets .pre').first.click()                     # As-Saffat ⇄ Qaf, Alafasy
    wait_cur(pg, '37:4', 15)
    wait(pg, "window.__tl.log.some(x => x.startsWith('src:blob'))", 10)
    at = cur(pg)
    n0 = len(asked)
    pg.locator('#kRec').click()
    pg.locator('#recList input[value=ayyub]').dispatch_event('click')    # the way a screen reader picks it: the wheel rolls there
    wait(pg, "window.__tl.set.rec === 'ayyub'", 5, 'the wheel to land on Ayyub')
    at = cur(pg)                                                  # the ayah playing when the wheel landed
    pg.locator('#shRec .js-close').click()
    pg.wait_for_timeout(300)
    src = pg.evaluate('window.__tl.au.currentSrc')
    check('Muhammad_Ayyoub_128kbps' in src and ayah_of(src) == int(at.split(':')[1]), f'the ayah playing ({at}) restarts in the new voice, not the next one')
    check(pg.locator('#lRec').inner_text().upper().startswith('MUHAMMAD AYYUB'), 'LCD shows Muhammad Ayyub')
    a1 = int(at.split(':')[1])
    wait_cur(pg, f'37:{a1 + 3}', 15)
    later = [u for u in asked[n0:] if '/data/' in u]
    check(later and all('Muhammad_Ayyoub' in u for u in later), f'every ayah after it is Ayyub ({len(later)} files)')
    check(not any('Alafasy' in u for u in asked[n0 + 1:] if '/data/' in u), 'no more Alafasy downloads')
    pg.locator('#skip').click(); wait_cur(pg, '50:0', 10)
    pg.wait_for_timeout(400)
    check('Muhammad_Ayyoub' in pg.evaluate('window.__tl.au.currentSrc'), 'the next surah (Qaf) is Ayyub too')
    check(pg.evaluate('window.__tl.set.rec') == 'ayyub', 'and it is remembered as your reciter')
    pg.locator('#play').click()
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    check(pg.locator('#lRec').inner_text().upper().startswith('MUHAMMAD AYYUB'), 'after reopening the app: still Ayyub')
    ctx.close()

    print('11. Qari wheel (springy): mouse wheel, drag and hold, tap, keyboard, click sound')
    ctx, pg = page(br, 1280, 860, False)
    wheel_js = """(() => { const W = window.__tl.wheel, box = document.getElementById('wheel').getBoundingClientRect();
      const i = Math.max(0, Math.min(W.n - 1, Math.round(W.disp() / W.h))), band = document.querySelectorAll('#wBand .wrow')[i].getBoundingClientRect();
      return { p: W.p, disp: W.disp(), h: W.h, mode: W.mode, idx: i, at: W.inputs[i].value, rec: window.__tl.set.rec, ticks: W.ticks,
               mid: (band.top + band.bottom) / 2 - (box.top + box.height / 2), ac: W.ac ? W.ac.state : 'none',
               checked: (W.inputs.find(x => x.checked) || {}).value, shown: document.querySelectorAll('#wBase .wrow:not([hidden])').length }; })()"""
    settled = "window.__tl.wheel.mode === 'idle'"
    names = pg.evaluate("['rot'].concat(RECITERS.map(r => r[0]))")
    pg.locator('#kRec').click(); pg.wait_for_timeout(200)
    w0 = pg.evaluate(wheel_js)
    check(w0['at'] == 'alafasy' and w0['checked'] == 'alafasy', f"opens on your reciter, in the band ({w0['at']})")
    check(abs(w0['mid']) < 1, f"the name sits exactly in the middle of the band ({w0['mid']:.2f} px)")
    check(pg.locator('#recList input[name=rec]').count() == 47, '47 choices (a different one each time + 46 reciters)')
    check(5 <= w0['shown'] <= 9, f"only the names near the band are drawn ({w0['shown']} of 46)")
    box = pg.locator('#wheel').bounding_box()
    cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    pg.mouse.move(cx, cy)
    for _ in range(6):                                            # six notches of a mouse wheel
        pg.mouse.wheel(0, 200); pg.wait_for_timeout(40)
    wait(pg, "window.__tl.set.rec !== 'alafasy'", 5, 'the wheel to land')
    wait(pg, settled, 3)
    w1 = pg.evaluate(wheel_js)
    check(w1['p'] % w1['h'] == 0 and abs(w1['mid']) < 1, f"it lands exactly on a name, never between two (p={w1['p']})")
    check(w1['rec'] == w1['at'] == w1['checked'] == names[7], f"mouse wheel: 6 notches → 6 names on, and that Qari is chosen ({w1['rec']})")
    check(w1['ticks'] >= 5, f"it clicked as names passed ({w1['ticks']} clicks)")
    check(w1['ac'] == 'running', f"click sound is live ({w1['ac']})")
    check(pg.locator('#lRec').inner_text().lower() == pg.evaluate("TL.REC[window.__tl.set.rec].name").lower(), 'LCD shows the new Qari')
    # drag with the button held: nothing is chosen until it is let go
    before = w1['rec']
    pg.mouse.move(cx, cy); pg.mouse.down()
    for k in range(1, 9):
        pg.mouse.move(cx, cy - k * 12); pg.wait_for_timeout(16)
    pg.wait_for_timeout(600)
    held = pg.evaluate(wheel_js)
    check(held['mode'] == 'drag' and held['rec'] == before and abs(held['disp'] - (w1['p'] + 96)) < 2, f"drag follows the pointer 1:1 and nothing changes while held ({held['disp'] - w1['p']:.0f} px)")
    pg.mouse.up()
    wait(pg, settled, 3)
    w2 = pg.evaluate(wheel_js)
    check(w2['rec'] == names[9] and w2['p'] == 9 * w2['h'], f"let go after 2 names: it lands on the 2nd ({w2['rec']})")
    # tap the name just below the band
    pg.wait_for_timeout(150)
    pg.mouse.click(cx, cy + 48)
    wait(pg, settled, 3)
    w3 = pg.evaluate(wheel_js)
    check(w3['rec'] == names[10] and abs(w3['mid']) < 1, f"tap the name below the band: it rolls in and is chosen ({w3['rec']})")
    # springy landing: a small overshoot that settles
    pg.evaluate("""() => { const W = window.__tl.wheel; window.__trace = []; const t0 = performance.now();
      (function f() { window.__trace.push(W.disp()); if (performance.now() - t0 < 900) requestAnimationFrame(f); })(); }""")
    pg.mouse.click(cx, cy - 48)                                    # tap the name above: rolls back up one
    pg.wait_for_timeout(1000)
    tr = pg.evaluate('window.__trace'); tgt = 9 * w3['h']
    over = tgt - min(tr)
    check(0.5 < over < 12, f"springy landing: it goes a little past the name and settles back ({over:.1f} px)")
    check(abs(tr[-1] - tgt) < 0.3, 'then rests exactly on it')
    # tap then Done at once, while it is still rolling
    wait(pg, settled, 3)
    pg.mouse.click(cx, cy + 96)
    pg.locator('#shRec .js-close').click()
    pg.wait_for_timeout(100)
    check(pg.evaluate('window.__tl.set.rec') == names[11], f"tap then Done at once: the tapped name counts ({pg.evaluate('window.__tl.set.rec')})")
    check(pg.locator('#shRec').is_hidden(), 'Done closes the sheet')
    pg.wait_for_timeout(300)
    check(pg.evaluate('window.__tl.wheel.ac.state') == 'suspended', 'closing lets the click sound rest (the recitation has the audio to itself)')
    pg.locator('#kRec').click(); pg.wait_for_timeout(200)
    check(pg.evaluate(wheel_js)['at'] == names[11], f'reopens on {names[11]}')
    pg.keyboard.press('Tab')                                      # from Done into the wheel
    focus = pg.evaluate("document.activeElement.name + ':' + document.activeElement.value")
    check(focus == 'rec:' + names[11], f'Tab goes from Done to the Qari in the band ({focus})')
    pg.keyboard.press('ArrowDown')
    wait(pg, f"window.__tl.set.rec === {json.dumps(names[12])}", 5, 'keyboard → next')
    wait(pg, settled, 3)
    k3 = pg.evaluate(wheel_js)
    check(k3['rec'] == k3['at'] == names[12], f'keyboard: arrow down rolls to the next Qari ({k3["rec"]})')
    check(pg.evaluate("document.querySelector('.wheel').matches(':has(input:focus-visible)')"), 'keyboard focus shows on the band')
    pg.mouse.move(cx, cy)
    for _ in range(24):                                           # a trackpad: many small moves, 96 px in all
        pg.mouse.wheel(0, 8); pg.wait_for_timeout(10)
    wait(pg, f"window.__tl.set.rec === {json.dumps(names[14])}", 5, 'trackpad → 2 names on')
    wait(pg, settled, 3)
    tp = pg.evaluate(wheel_js)
    check(tp['rec'] == tp['at'] == names[14] and tp['p'] % tp['h'] == 0, f"trackpad: the wheel follows the fingers and lands on a name ({tp['rec']})")
    pg.locator('#optClick').click()
    check(pg.evaluate('window.__tl.set.click') is False, 'click sound can be switched off')
    pg.wait_for_timeout(300)
    pg.mouse.move(cx, cy)
    for _ in range(3):
        pg.mouse.wheel(0, -200); pg.wait_for_timeout(40)
    wait(pg, f"window.__tl.set.rec === {json.dumps(names[11])}", 5, 'the wheel to land')
    check(pg.evaluate('window.__tl.set.rec') == names[11], 'three notches back: three names back')
    check(pg.evaluate('window.__tl.wheel.ac.state') != 'running', 'switched off: the wheel turns silently')
    pg.keyboard.press('Escape')
    check(pg.locator('#shRec').is_hidden(), 'Escape closes the sheet')
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    check(pg.evaluate('window.__tl.set.click') is False, 'the click setting is remembered')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()

    print('12. Qari wheel on an iPhone-size touch screen: hold, flick, stretchy ends, tap')
    ctx, pg = page(br, 390, 844)
    pg.locator('#presets .pre').first.click()                     # playing, so a change switches the voice live
    wait_cur(pg, '37:2', 15)
    pg.locator('#kRec').tap(); pg.wait_for_timeout(300)
    pg.screenshot(path=str(SHOTS / '09-qari-wheel.png'))
    cdp = ctx.new_cdp_session(pg)
    box = pg.locator('#wheel').bounding_box()
    cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    def touch(kind, y=None):
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if y is None else [{'x': cx, 'y': y}]})
    touch('touchStart', cy + 60)
    for k in range(1, 13):
        touch('touchMove', cy + 60 - k * 12); pg.wait_for_timeout(16)
    pg.wait_for_timeout(700)                                      # finger still down and still
    held = pg.evaluate(wheel_js)
    check(held['mode'] == 'drag' and held['rec'] == 'alafasy' and abs(held['disp'] - (48 + 144)) < 2, f"finger held: the wheel follows it ({held['disp'] - 48:.0f} px) and nothing changes yet")
    touch('touchEnd')
    wait(pg, settled, 3)
    up = pg.evaluate(wheel_js)
    check(up['rec'] == up['at'] == names[4] and up['p'] % up['h'] == 0, f"finger lifted (slowly): it lands on the name under the band ({up['rec']})")
    pg.wait_for_timeout(300)
    check(pg.evaluate('window.__tl.S.cur.rec') == up['rec'], 'the ayah playing switched to the new voice')
    t0, p0, y = up['ticks'], up['p'], cy + 80
    touch('touchStart', y)
    for k in range(6):                                            # a quick flick: 156 px in about 50 ms, then let go
        y -= 26; touch('touchMove', y); pg.wait_for_timeout(8)
    touch('touchEnd')
    wait(pg, settled, 4)
    fl = pg.evaluate(wheel_js)
    check(fl['p'] - p0 > 156 + 48, f"a flick glides on after the finger lets go ({(fl['p'] - p0) / fl['h']:.0f} names for a 156 px swipe)")
    check(fl['rec'] == fl['at'] and fl['p'] % fl['h'] == 0, f"…then lands on one name ({fl['rec']})")
    check(fl['ticks'] - t0 >= 4, f"clicking as each name passes ({fl['ticks'] - t0} clicks)")
    # stretchy top end: back to the first name, then pull further down
    pg.locator('#recList input[value=rot]').dispatch_event('click')
    wait(pg, "window.__tl.set.rec === 'rot'", 5, 'roll to the top'); wait(pg, settled, 3)
    touch('touchStart', cy - 40)
    for k in range(1, 16):
        touch('touchMove', cy - 40 + k * 12); pg.wait_for_timeout(16)
    st = pg.evaluate(wheel_js)
    check(-110 < st['disp'] < -30, f"pull past the top: it stretches, but less than the finger moves ({-st['disp']:.0f} px for 180 px)")
    touch('touchEnd')
    wait(pg, settled, 3)
    back = pg.evaluate(wheel_js)
    check(back['p'] == 0 and back['at'] == 'rot' and abs(back['mid']) < 1, 'let go: it springs back to the first name')
    pg.locator('#recList input[value=ayyub]').dispatch_event('click')
    wait(pg, "window.__tl.set.rec === 'ayyub'", 5, 'roll to Ayyub'); wait(pg, settled, 3)
    pg.touchscreen.tap(cx, cy + 48)
    wait(pg, settled, 3)
    check(pg.evaluate('window.__tl.set.rec') == names[20], f"tap the name below the band on a touch screen ({pg.evaluate('window.__tl.set.rec')})")
    w = pg.evaluate("(() => { const s = document.querySelector('#shRec .sheet-in'); return [s.scrollWidth, s.clientWidth]; })()")
    check(w[0] <= w[1] + 1, f'Qari sheet fits the phone ({w})')
    pg.mouse.move(cx, cy); touch('touchStart', cy + 30); touch('touchMove', cy + 10); pg.wait_for_timeout(50)
    pg.screenshot(path=str(SHOTS / '12-qari-wheel-moving.png'))
    touch('touchEnd'); wait(pg, settled, 3)
    pg.evaluate("document.documentElement.dataset.light = 'amber'")
    pg.wait_for_timeout(200)
    pg.screenshot(path=str(SHOTS / '10-qari-wheel-amber.png'))
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()
    ctx, pg = page(br, 360, 640)
    pg.locator('#kRec').tap(); pg.wait_for_timeout(300)
    pg.screenshot(path=str(SHOTS / '11-qari-wheel-360.png'))
    vis = pg.evaluate("(() => { const s = document.querySelector('#shRec .sheet-in').getBoundingClientRect(), w = document.querySelector('.wheel').getBoundingClientRect(); return w.top >= s.top && w.bottom <= innerHeight; })()")
    check(vis, 'small phone (360×640): the whole wheel is on screen when the sheet opens')
    ctx.close()
    ctx, pg = page(br, 390, 844)
    pg.emulate_media(reduced_motion='reduce')
    pg.locator('#kRec').tap(); pg.wait_for_timeout(200)
    pg.touchscreen.tap(cx, cy + 48)
    wait(pg, settled, 3)
    rm = pg.evaluate(wheel_js)
    check(rm['rec'] == 'basit' and abs(rm['mid']) < 1, 'reduce-motion setting: flat list, no bounce, tap still works')
    ctx.close()

    print('13. Anonymous counts (GoatCounter site "telcusub"): what is sent, what never is, the off switch')
    check(not gc_hits, f'scenarios 1-12 (a local test copy) sent no counts at all ({len(gc_hits)})')
    ctx, pg = page(br, 390, 844, query='?test=1&tally=test')
    pg.wait_for_timeout(300)
    q = lambda u: parse_qs(urlparse(u).query)
    ps = lambda: [q(u).get('p', [''])[0] for u in gc_hits]
    h0 = q(gc_hits[0]) if gc_hits else {}
    check(len(gc_hits) == 1 and urlparse(gc_hits[0]).hostname == 'telcusub.goatcounter.com' and urlparse(gc_hits[0]).path == '/count', f'opening the app: one visit to telcusub.goatcounter.com/count ({len(gc_hits)})')
    check(h0.get('p') == ['/'] and 'e' not in h0 and h0.get('t', [''])[0].startswith('Tilawa'), f"the visit: page and title ({h0.get('p')}, {h0.get('t')})")
    check(set(h0) <= {'p', 't', 'r', 's', 'b', 'rnd'}, f'the visit carries nothing else: page, title, referrer, screen width ({sorted(h0)})')
    pg.locator('#kRuq').click(); wait_cur(pg, '1:1', 10)
    pg.wait_for_timeout(200)
    check('play/ruqyah' in ps() and 'qari/alafasy' in ps(), f'RUQYAH key: counts play/ruqyah and the Qari ({ps()[1:]})')
    ev = [q(u) for u in gc_hits[1:]]
    check(ev and all(e.get('e') == ['true'] for e in ev), 'plays are sent as events, not page visits')
    check(any(e.get('t') == ['Qari: Mishary Rashid Alafasy'] for e in ev), 'the Qari has a readable title')
    pg.locator('#kRuq').click()                                   # pause
    pg.locator('#presets .pre').first.click(); pg.wait_for_timeout(400)
    pg.locator('#play').click(); pg.locator('#presets .pre').first.click(); pg.wait_for_timeout(400)
    check(ps().count('play/mix/saffat-qaf') == 1, f"a ready-made mix counts by its id, and a second tap within 20 s isn't counted twice ({ps().count('play/mix/saffat-qaf')})")
    pg.locator('.nav[data-v=vSurah]').click(); pg.wait_for_timeout(200)
    pg.locator('#sList [data-play="67"]').click(); pg.wait_for_timeout(200)
    pg.locator('#plPick button').first.click(); pg.wait_for_timeout(400)
    sh = [q(u) for u in gc_hits if 'play%2Fsurah%2F67' in u or 'play/surah/67' in unquote(u)]
    check(sh and sh[0].get('t') == ['Surah 67 · Al-Mulk'], f"a surah from the list: play/surah/67, 'Surah 67 · Al-Mulk' ({sh[0].get('t') if sh else None})")
    pg.locator('.nav[data-v=vMix]').click()
    pg.locator('#newMix').click()
    pg.locator('#mxName').fill('Secret family name mix')
    pg.select_option('#aS', '36'); pg.locator('#aGo').click()
    pg.locator('#mxPlay').click(); pg.wait_for_timeout(400)
    check('play/my-mix' in ps(), 'your own mix counts only as play/my-mix')
    check(not any('secret' in unquote(u).lower() or 'family' in unquote(u).lower() for u in gc_hits), "the name you gave your mix is never sent")
    pg.locator('.nav[data-v=vPlay]').click()
    pg.locator('#kRec').click(); pg.wait_for_timeout(150)
    pg.locator('#recList input[value=ayyub]').dispatch_event('click')
    wait(pg, "window.__tl.set.rec === 'ayyub'", 5, 'Ayyub')
    pg.locator('#shRec .js-close').click(); pg.wait_for_timeout(200)
    check('qari/ayyub' in ps(), 'changing the Qari while playing counts the new Qari')
    check(all(k in {'p', 't', 'r', 's', 'b', 'rnd', 'e'} for u in gc_hits for k in q(u)), 'no count carries anything beyond page/event, title, referrer, screen width')
    check(all(q(u).get('b') == ['153'] for u in gc_hits), 'a robot browser (this test) marks itself, so the real dashboard would leave it out')
    pg.locator('#play').click()
    pg.locator('#kInfo').click(); pg.wait_for_timeout(150)
    check(pg.locator('#optCount').is_checked() and 'GoatCounter' in pg.locator('#shInfo').inner_text(), 'Info explains the counts, with the switch on')
    pg.locator('#optCount').click()
    pg.locator('#shInfo .js-close').click()
    n = len(gc_hits)
    pg.locator('#kRuq').click(); pg.wait_for_timeout(400)
    check(len(gc_hits) == n, 'switched off: playing sends nothing')
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    check(len(gc_hits) == n and pg.evaluate('window.__tl.tally.why()') == 'switched off', 'switched off: reopening sends nothing either, and it stays off')
    pg.locator('#kInfo').click(); pg.wait_for_timeout(150)
    check(not pg.locator('#optCount').is_checked(), 'Info shows it off')
    pg.locator('#optCount').click(); pg.locator('#shInfo .js-close').click()
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    check(len(gc_hits) == n + 1, 'switched back on: counting again')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()
    n = len(gc_hits)
    ctx, pg = page(br, 390, 844, query='?test=1&tally=test', gpc=True)
    pg.wait_for_timeout(300)
    pg.locator('#kRuq').click(); pg.wait_for_timeout(500)
    check(len(gc_hits) == n and pg.evaluate('window.__tl.tally.why()').startswith('browser asks'), 'a browser that asks not to be tracked (Global Privacy Control): nothing is sent')
    ctx.close()

    print('14. A phone that saved Tilawa before the Ruqyah update')
    ctx, pg = page(br)
    old = pg.evaluate("""(() => {
      const OLD = [{k:'s',s:1},{k:'r',s:2,a:1,b:5},{k:'r',s:2,a:102,b:102},{k:'r',s:2,a:163,b:164},{k:'r',s:2,a:255,b:257},{k:'r',s:2,a:284,b:286},{k:'r',s:3,a:18,b:19},{k:'r',s:7,a:54,b:56},{k:'r',s:7,a:117,b:122},{k:'r',s:10,a:81,b:82},{k:'r',s:20,a:69,b:69},{k:'r',s:23,a:115,b:118},{k:'r',s:37,a:1,b:10},{k:'r',s:46,a:29,b:32},{k:'r',s:55,a:33,b:36},{k:'r',s:59,a:21,b:24},{k:'r',s:72,a:1,b:9},{k:'s',s:109},{k:'s',s:112},{k:'s',s:113},{k:'s',s:114}];
      const mixes = window.__tl.mixesNow.filter(m => m.id !== 'baqarah-home').map(m => m.id === 'ruqyah' ? Object.assign({}, m, { items: OLD }) : m);
      localStorage.setItem('tl.mixes', JSON.stringify(mixes));
      localStorage.setItem('tl.starters', JSON.stringify(mixes.map(m => m.id)));
      return OLD.length; })()""")
    keys = pg.evaluate("Object.keys(localStorage)")
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    rq = pg.evaluate("window.__tl.mixesNow.find(m => m.id === 'ruqyah').items")
    check(len(rq) == pg.evaluate("RUQYAH_PARTS.filter(p => p[0].k !== 'd').length") and rq[1] == {'k': 'r', 's': 2, 'a': 1, 'b': 4}, f'an unedited old Ruqyah (ilaj) mix gets the new ayahs ({old} → {len(rq)} parts)')
    check(pg.evaluate("window.__tl.mixesNow.some(m => m.id === 'baqarah-home')"), 'and Al-Baqarah for the home is added to Mixes')
    pg.evaluate("""(() => { const mixes = window.__tl.mixesNow.map(m => m.id === 'ruqyah' ? Object.assign({}, m, { items: [{k:'s',s:1},{k:'s',s:36}] }) : m);
      localStorage.setItem('tl.mixes', JSON.stringify(mixes)); })()""")
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    check(len(pg.evaluate("window.__tl.mixesNow.find(m => m.id === 'ruqyah').items")) == 2, 'a Ruqyah (ilaj) mix you edited yourself is left alone')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()

    print('15. The Player fits one iPhone screen, in Safari and from the home screen')
    UA15 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1'
    fit_js = """(() => { const v = document.getElementById('vPlay'), m = document.getElementById('mushaf'), f = document.querySelector('#vPlay .fns').getBoundingClientRect(), nav = document.querySelector('.navbar').getBoundingClientRect();
      const cut = [...document.querySelectorAll('#presets .pre .nm')].filter(n => n.scrollHeight > n.clientHeight + 1 && n.clientHeight < 2 * parseFloat(getComputedStyle(n).lineHeight) - 0.5).length;
      const small = [...document.querySelectorAll('#vPlay .lbl, #lcd .lr, .nav')].filter(e => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 11).length;
      return { fits: v.scrollHeight <= v.clientHeight + 1, h: [v.scrollHeight, v.clientHeight], win: m.clientHeight, scrolls: m.scrollHeight > m.clientHeight + 4, keys: f.bottom <= nav.top + 0.5, cut, small,
               inside: [...document.querySelectorAll('#vPlay .fns .key')].every(k => k.querySelector('.lbl')), row: getComputedStyle(document.getElementById('presets')).display }; })()"""
    for tag, w, h in (('iPhone SE in Safari', 375, 553), ('iPhone 15 in Safari', 393, 659), ('iPhone 15 Pro Max in Safari', 430, 739), ('iPhone 15 from the home screen', 393, 852)):
        ctx = br.new_context(viewport={'width': w, 'height': h}, device_scale_factor=3, is_mobile=True, has_touch=True, user_agent=UA15)
        ctx.route(AUDIO, audio_route); star(ctx, F8)
        pg = ctx.new_page(); pg.errors = []; pg.on('pageerror', lambda e, pg=pg: pg.errors.append(str(e)))
        pg.goto(BASE + '/?test=1'); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
        pg.evaluate("window.__tl.startMix({ id: 'adhoc', name: 'Al-Baqarah 282', items: [{ k: 'r', s: 2, a: 282, b: 283 }] })")
        wait_cur(pg, '2:282', 10); pg.wait_for_timeout(500)
        r = pg.evaluate(fit_js)
        check(r['fits'] and r['keys'], f"{tag} ({w}×{h}): the whole Player fits, Info and Loop keys above the bar ({r['h'][0]} of {r['h'][1]} px)")
        check(r['scrolls'] and r['win'] >= 100, f"{tag}: the longest ayah (2:282) scrolls inside its {r['win']} px window instead of pushing keys off")
        check(r['cut'] == 0 and r['small'] == 0 and r['inside'] and r['row'] == 'flex', f"{tag}: favourite names not cut, no label under 11 px, key names inside the keys, favourites in one swipeable row")
        if w == 393 and h == 659:
            pg.screenshot(path=str(SHOTS / '14-player-iphone15-safari.png'))
            pg.locator('#presets .pre').nth(6).click(); pg.wait_for_timeout(900)
            vis = pg.evaluate("(() => { const s = document.getElementById('presets').getBoundingClientRect(), b = document.querySelector('#presets .pre.cur').getBoundingClientRect(); return b.left >= s.left - 1 && b.right <= s.right + 1; })()")
            check(vis, 'the favourite that is playing (P7) slides into view in the row')
            m = pg.locator('#mushaf'); m.evaluate('e => e.scrollTop = 200')
            pg.locator('#next').click(); pg.wait_for_timeout(700)
            check(m.evaluate('e => e.scrollTop') == 0, 'each new ayah starts at the top of its window')
        if w == 375:
            pg.screenshot(path=str(SHOTS / '15-player-iphone-se-safari.png'))
        check(not pg.errors, f'{tag}: no errors')
        ctx.close()
    ctx, pg = page(br, 1280, 860, False)
    d = pg.evaluate("(() => ({ side: !!document.getElementById('mushaf2').offsetParent, grid: getComputedStyle(document.getElementById('presets')).display, cols: getComputedStyle(document.getElementById('presets')).gridTemplateColumns.split(' ').length }))()")
    check(d['side'] and d['grid'] == 'grid' and d['cols'] == 4, f'computer: the wide layout stays as it was (ayah beside the deck, favourites in a 4×2 grid) ({d})')
    ctx.close()

    print('16. Audit fixes: damaged saved mixes, importing a backup twice, keyboard and screen-reader access')
    ctx, pg = page(br, favs=None)
    pg.evaluate("localStorage.removeItem('tl.favs')")             # saved by a version from before favourites
    pg.evaluate("""localStorage.setItem('tl.mixes', JSON.stringify([{ id: 1 }, 'x', null, { name: '<img src=x onerror=alert(1)>', items: [{ k: 's', s: 36 }] }, { name: 'ok', items: 'nope' }, { name: 'Twin A', items: [{ k: 's', s: 67 }] }, { name: 'Twin B', items: [{ k: 's', s: 67 }] }]))""")
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    ms = pg.evaluate("window.__tl.mixesNow.map(m => [m.id, m.name, m.items.length])")
    check(all(m[2] > 0 for m in ms), f'damaged saved mixes: empty ones are dropped ({[m[1] for m in ms][:4]}…)')
    check(len({m[0] for m in ms}) == len(ms), 'every mix has its own id, even ones saved without one')
    check(pg.evaluate("document.querySelectorAll('#presets img, #vMix img').length") == 0, 'a mix name with HTML in it stays plain text')
    pg.locator('#presets .pre').first.click(); wait_cur(pg, '36:1', 10)
    check(cur(pg) == '36:1', 'and P1 plays it')
    pg.locator('#kInfo').click(); pg.wait_for_timeout(200)
    n0 = pg.evaluate('window.__tl.mixesNow.length')
    backup = json.dumps([{'name': 'Backup mix', 'items': [{'k': 's', 's': 18}]}, {'name': 'Twin A', 'items': [{'k': 's', 's': 67}]}])
    pg.locator('#bkText').fill(backup); pg.locator('#bkLoad').click(); pg.wait_for_timeout(200)
    n1 = pg.evaluate('window.__tl.mixesNow.length')
    pg.locator('#bkText').fill(backup); pg.locator('#bkLoad').click(); pg.wait_for_timeout(200)
    n2 = pg.evaluate('window.__tl.mixesNow.length')
    check(n1 == n0 + 1 and n2 == n1, f'importing a backup adds only new mixes; importing it twice adds nothing twice ({n0} → {n1} → {n2})')
    check('already here' in pg.locator('#toast').inner_text().lower(), f"…and says so ({pg.locator('#toast').inner_text()})")
    pg.keyboard.press('Escape')
    names = pg.evaluate("""(() => { const name = (el) => el.getAttribute('aria-label') || el.textContent.replace(/\\s+/g, ' ').trim();
      return { p1: name(document.querySelector('#presets .pre')), lang: name(document.getElementById('kLang')), info: name(document.getElementById('kInfo')), light: name(document.getElementById('kLight')) }; })()""")
    check(names['p1'].startswith('P1 ') and names['lang'].startswith('SO Text') and names['info'].startswith('Info') and names['light'].startswith('Light'), f'buttons are announced by what is printed on them, so voice control works ({names})')
    check(pg.evaluate("(() => { const m = document.getElementById('mushaf'); return m.tabIndex === 0 && m.getAttribute('role') === 'region'; })()"), 'the ayah window can be reached and scrolled with the keyboard')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()
    ctx, pg = page(br, 1280, 860, False)
    pg.locator('#presets .pre').nth(1).click(); pg.wait_for_timeout(1200)
    side = pg.evaluate("(() => { const a = document.querySelector('aside.side'), m = document.getElementById('mushaf2'); return { hidden: a.getAttribute('aria-hidden'), shown: !!m.offsetParent, text: m.textContent.trim().length > 10, tab: m.tabIndex }; })()")
    check(side['hidden'] is None and side['shown'] and side['text'] and side['tab'] == 0, f'computer: the ayah beside the deck is readable by screen readers and the keyboard ({side})')
    check(pg.evaluate("[...document.querySelectorAll('.mushaf')].filter(m => m.offsetParent).length") == 1, 'computer: only one ayah box is shown, so nothing is read twice')
    ctx.close()

    print('17. Sheikh Abdulrashid Ali Sufi: one MP3 per surah, cut at the ayahs')
    T = {}
    for i, enc in enumerate(WHOLE['sufi']['t']):
        x, T[i + 1] = 0, []
        for d in enc.split(' '):
            x += int(d, 36); T[i + 1].append(x / 1000)
    logs = lambda pg: pg.evaluate('window.__tl.log.filter(x => x.startsWith("src:"))')
    now = lambda pg: pg.evaluate('window.__tl.au.currentTime')
    play = lambda pg, items, more='': pg.evaluate("([items]) => window.__tl.startMix({ id: 'adhoc', name: 'Sufi test', rec: 'sufi', loop: false, items: items })", [items])
    ctx, pg = page(br)
    del slices[:]
    play(pg, [{'k': 's', 's': 112}, {'k': 's', 's': 113}])
    wait_cur(pg, '112:0', 10); pg.wait_for_timeout(700)
    check(logs(pg) == ['src:win:5'], f'the surah starts at once, streaming his own recording: basmala and 4 ayahs in one piece ({logs(pg)})')
    check(pg.locator('#lRec').inner_text().lower() == 'abdulrashid ali sufi', 'the LCD names him')
    pg.locator('#next').click(); pg.locator('#next').click(); pg.wait_for_timeout(400)
    check(cur(pg) == '112:2' and abs(now(pg) - T[112][1]) < 1.2 and now(pg) >= T[112][1] - 0.05, f'Next goes to the exact start of the ayah in the file ({now(pg):.2f} s; ayah 2 starts at {T[112][1]:.2f} s)')
    pg.locator('#prev').click(); pg.wait_for_timeout(300)
    check(cur(pg) == '112:1' and abs(now(pg) - T[112][0]) < 1, 'Prev goes back one ayah')
    pg.evaluate(f'window.__tl.au.currentTime = {T[112][2] - 0.6}'); wait_cur(pg, '112:3', 5)
    check(cur(pg) == '112:3', 'the ayah on the screen changes when the recitation reaches it')
    want = (113, WHOLE['sufi']['head'][112], WHOLE['sufi']['size'][112] - 1)
    check(want in slices, f'surah 113 is downloaded ahead meanwhile ({slices})')
    dur = pg.evaluate('window.__tl.au.duration')
    pg.evaluate(f'window.__tl.au.currentTime = {dur - 0.8}'); wait_cur(pg, '113:0', 6); pg.wait_for_timeout(400)
    check(logs(pg)[-1] == 'src:blob:6', f'then 113 follows from the copy downloaded ahead ({logs(pg)})')
    marks = pg.evaluate('window.__tl.S.ch.marks')
    check(marks[0] == 0 and all(abs(m - t) < 0.06 for m, t in zip(marks[1:], T[113])), f'its ayah marks match the timings ({[round(m, 2) for m in marks]})')
    ctx.close()

    ctx, pg = page(br)
    del slices[:]
    play(pg, [{'k': 'r', 's': 2, 'a': 255, 'b': 255}, {'k': 'r', 's': 36, 'a': 1, 'b': 5}, {'k': 'r', 's': 67, 'a': 3, 'b': 4}])
    wait_cur(pg, '2:255', 10); pg.wait_for_timeout(900)
    check(T[2][254] - 0.05 <= now(pg) <= T[2][254] + 2.5, f'Ayat al-Kursi alone: starts at its place inside the 2-hour surah ({now(pg):.1f} s)')
    pg.evaluate("""() => { const au = window.__tl.au; window.__max = 0; const id = setInterval(() => { if (window.__tl.S.cur.s === 2) window.__max = Math.max(window.__max, au.currentTime); else clearInterval(id); }, 5); }""")
    pg.evaluate(f'window.__tl.au.currentTime = {T[2][255] - 1.2}')
    wait(pg, "window.__tl.S.cur.s === 36", 6, 'the end of 2:255')
    over = pg.evaluate('window.__max') - T[2][255] - 0.07
    check(-0.12 < over < 0.12, f'and stops in the pause before 2:256, without running into it ({over * 1000:+.0f} ms)')
    pg.wait_for_timeout(500)
    a, b = (WHOLE['sufi']['head'][35] + int(16 * x) for x in (0, T[36][5] * 1000))
    got = [x for x in slices if x[0] == 36]
    check(got and got[0][1] == a and abs(got[0][2] - b - 70 * 16) <= 16, f'Ya-Sin 1-5 with its basmala: only that piece is downloaded ({got} of {WHOLE["sufi"]["size"][35]} bytes)')
    check(logs(pg)[-1] == 'src:blob:6', f'played from that piece ({logs(pg)[-1]})')
    pg.locator('#skip').click(); wait_cur(pg, '67:3', 6); pg.wait_for_timeout(600)
    dur = pg.evaluate('window.__tl.au.duration')
    check(logs(pg)[-1] == 'src:blob:2' and abs(dur - (T[67][4] - T[67][2] + 0.13)) < 0.1, f'ayahs from the middle of a surah: the piece is as long as those two ayahs ({dur:.2f} s)')
    ctx.close()

    ctx, pg = page(br)
    pg.evaluate("window.__tl.startMix({ id: 'adhoc', name: 'x', items: [{ k: 's', s: 37 }] })")
    wait_cur(pg, '37:2', 15)
    pg.locator('#kRec').click(); pg.wait_for_timeout(150)
    pg.locator('#recList input[value=sufi]').dispatch_event('click')
    wait(pg, "window.__tl.set.rec === 'sufi'", 5, 'Sufi'); at = cur(pg); pg.locator('#shRec .js-close').click(); pg.wait_for_timeout(900)
    a0 = int(at.split(':')[1])
    check(pg.evaluate('window.__tl.S.cur.rec') == 'sufi' and T[37][a0 - 1] - 0.05 <= now(pg) <= T[37][a0 - 1] + 3, f'changing to him mid-surah: the ayah playing ({at}) starts again in his voice')
    t0 = now(pg)
    pg.evaluate("window.__tl.au.dispatchEvent(new Event('error'))"); pg.wait_for_timeout(1500)
    check(t0 - 0.5 <= now(pg) <= t0 + 4 and pg.evaluate('!window.__tl.au.paused') and pg.evaluate('window.__tl.S.cur.s') == 37, f'the line drops in the middle of the surah: it picks up where it was ({t0:.1f} → {now(pg):.1f} s)')
    pg.evaluate("document.getElementById('kInfo').click()"); pg.wait_for_timeout(150)
    check('mp3quran' in pg.locator('#shInfo').inner_text().lower(), 'Info credits MP3Quran.net and the timings')
    ctx.close()

    for name, cors, resized in (('his server stops allowing pieces (or an iPhone older than iOS 16)', False, False), ('the file on his server was replaced', True, True)):
        policy['cors']['server16.mp3quran.net'], policy['resized'] = cors, resized
        ctx, pg = page(br)
        play(pg, [{'k': 'r', 's': 112, 'a': 1, 'b': 2}, {'k': 'r', 's': 113, 'a': 2, 'b': 3}])
        wait_cur(pg, '112:0', 10); pg.wait_for_timeout(500)
        pg.evaluate(f'window.__tl.au.currentTime = {T[112][2] - 0.8}')
        wait_cur(pg, '113:2', 6); pg.wait_for_timeout(700)
        check(all(x.startswith('src:win') for x in logs(pg)) and len(logs(pg)) == 2 and T[113][1] - 0.05 <= now(pg) <= T[113][1] + 2, f'{name}: it streams instead, still from the right place ({logs(pg)})')
        ctx.close()
    policy['cors']['server16.mp3quran.net'], policy['resized'] = True, False
    ctx, pg = page(br)
    pg.evaluate('window.__tl.set.basm = false')
    play(pg, [{'k': 's', 's': 114}]); wait_cur(pg, '114:1', 10); pg.wait_for_timeout(500)
    check(T[114][0] - 0.05 <= now(pg) <= T[114][0] + 2, f'basmala switched off: starts straight at ayah 1 ({now(pg):.1f} s)')
    ctx.close()

    iph = br.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=True, has_touch=True,
                         user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1')
    ip = iph.new_page(); ip.goto(BASE + '/?test=1'); ip.wait_for_function('window.__tl'); ip.wait_for_timeout(300)
    check(not ip.locator('#volrow').is_visible(), 'iPhone: no volume slider (it uses the side buttons)')
    ip.screenshot(path=str(SHOTS / '08-iphone-no-volume.png'))
    iph.close()

    print('18. The printed mushaf: 604 pages, the meaning when you want it, turning with the recitation')
    ctx, pg = page(br, 393, 852)
    R = lambda: pg.evaluate("(() => { const r = window.__tl.R, m = document.getElementById('mFlow'); return { p: r.p, away: r.away, at: Math.round(Math.abs(m.scrollLeft) / m.clientWidth) + 1, off: Math.round(Math.abs(Math.abs(m.scrollLeft) - (r.p - 1) * m.clientWidth)) }; })()")
    on_page = lambda p: pg.wait_for_selector(f'.mp[data-p="{p}"] .ay', timeout=8000, state='attached') and pg.wait_for_timeout(450)
    pg.locator('.nav[data-v=vRead]').click(); on_page(1)
    check(R()['p'] == 1 and pg.locator('#mMean').is_hidden() and pg.locator('#rMean').get_attribute('aria-pressed') == 'false', 'opens at page 1, with the meaning hidden')
    pg.select_option('#rSel', '36'); on_page(440)
    q = R(); check(q['p'] == 440 and q['at'] == 440 and q['off'] <= 1, f'choosing Ya-Sin opens page 440 ({q})')
    ink = pg.evaluate("(() => { const c = document.querySelector('.mp[data-p=\"440\"] canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; return [c.width, c.height, +(n / (c.width * c.height)).toFixed(3)]; })()")
    check(ink[0] > 600 and 0.03 < ink[2] < 0.3, f'the page is drawn, sharp enough for the screen ({ink})')
    ay = pg.evaluate("[...document.querySelectorAll('.mp[data-p=\"440\"] .ay')].map(e => e.dataset.s + ':' + e.dataset.a)")
    check(ay == ['35:45'] + [f'36:{i}' for i in range(1, 13)], f'page 440 holds the end of Fatir and 36:1 to 36:12, as printed ({ay[0]}…{ay[-1]})')
    pg.screenshot(path=str(SHOTS / '20-mushaf.png'))
    pg.locator('#rNext').click(); on_page(441); pg.wait_for_timeout(500)
    q = R(); check(q['p'] == 441 and q['off'] <= 1, f'next page arrow turns one page ({q})')
    pg.locator('#mFlow').focus(); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(900)
    check(R()['p'] == 440, 'on a keyboard the arrow keys turn pages, right to left like the book')
    pg.evaluate("document.getElementById('mFlow').scrollBy({ left: -document.getElementById('mFlow').clientWidth, behavior: 'smooth' })"); pg.wait_for_timeout(900)
    check(R()['p'] == 441, 'a swipe turns the page')
    cdp = ctx.new_cdp_session(pg)

    def finger(x0, x1, y=400, wait_ms=0):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y}]})
        for i in range(1, 13 if x1 != x0 else 1):
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * i / 12, 'y': y}]}); pg.wait_for_timeout(12)
        pg.wait_for_timeout(wait_ms)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(900)
    finger(80, 330); a1 = R()['p']; finger(330, 80); a2 = R()['p']
    check(a1 == 442 and a2 == 441 and cur(pg) is None, f'a finger swiping to the right turns to the next page, to the left goes back, and starts nothing by mistake ({a1}, {a2})')
    finger(200, 200, wait_ms=700)
    check(pg.locator('#mMean').is_visible() and cur(pg) is None, 'a finger held on an ayah shows its meaning and does not play it')
    pg.locator('#mMeanX').click()
    pg.evaluate("window.__tl.goPage(562)"); on_page(562)
    m = pg.evaluate("(() => { const s = document.querySelector('.mp[data-p=\"562\"]'); return { marks: [...s.querySelectorAll('.mq2')].map(e => e.getAttribute('aria-label')), top: s.querySelector('.mb').innerText.replace(/\\s+/g, ' ').trim(), no: s.querySelector('.mb b').textContent, heads: s.querySelectorAll('.mh').length, small: [...s.querySelectorAll('.mb span, .mb b, .mq2')].filter(e => parseFloat(getComputedStyle(e).fontSize) < 11).length }; })()")
    check(m['marks'] == ['Juz 29 starts here'] and 'الملك' in m['top'] and 'التاسع والعشرون' in m['top'] and m['no'] == '٥٦٢' and m['heads'] == 1 and m['small'] == 0, f"page 562: surah, juz, page number and the Juz 29 mark ({m})")
    lab = {}
    for n in (5, 11, 416, 600):
        pg.evaluate(f"window.__tl.goPage({n})"); on_page(n)
        lab[n] = pg.evaluate(f"[...document.querySelectorAll('.mp[data-p=\"{n}\"] .mq2')].map(e => e.getAttribute('aria-label'))")
    check(lab[5] == ['A quarter of Hizb 1'] and lab[11] == ['Hizb 2 starts here'] and lab[416] == ['Sajdah'], f'quarter, hizb and sajdah marks in the margin ({lab})')
    check(pg.evaluate("document.querySelectorAll('.mp canvas').length") <= 5, 'only the page on screen and its neighbours are kept in memory')

    pg.evaluate("window.__tl.goPage(293)"); on_page(293)
    pg.locator('.mp[data-p="293"] .ay[data-s="18"][data-a="4"] i').first.click(); wait_cur(pg, '18:4', 8)
    check(pg.evaluate("window.__tl.S.mix.name") == 'Al-Kahf 18:4 → end of the mushaf', f"tapping an ayah plays on from it through the mushaf ({pg.evaluate('window.__tl.S.mix.name')})")
    wait_cur(pg, '18:5', 10); wait(pg, 'window.__tl.R.p === 294', 4); pg.wait_for_timeout(700)
    q = R(); check(q['p'] == 294 and q['off'] <= 1, f'the page turns by itself when the recitation reaches the next one ({q})')
    check(pg.locator('.mp[data-p="294"] .ay.on').count() == 1, 'and the ayah being recited is coloured there')
    pg.evaluate("document.getElementById('mFlow').scrollBy({ left: -document.getElementById('mFlow').clientWidth, behavior: 'smooth' })"); pg.wait_for_timeout(700)
    c0 = cur(pg); wait(pg, f"window.__tl.S.cur.s + ':' + window.__tl.S.cur.a !== {json.dumps(c0)}", 6); pg.wait_for_timeout(500)
    q = R(); check(q['p'] == 295 and q['away'], f'look at another page while it plays, and it stays there ({q})')
    check(pg.locator('#mBack').is_visible() and 'Back to Al-Kahf 18:' in pg.locator('#mBack').inner_text(), f"with a way back ({pg.locator('#mBack').inner_text()})")
    pg.locator('#mBack').click(); wait(pg, 'window.__tl.R.p <= 294', 4); pg.wait_for_timeout(500)
    check(not pg.locator('#mBack').is_visible() and not R()['away'], 'one tap brings you back to the ayah')

    pg.locator('#dPlay').click(); pg.wait_for_timeout(200)
    c0 = cur(pg); pn = R()['p']
    pg.locator('#rMean').click(); pg.wait_for_timeout(500)
    tx = pg.locator('#mMeanTx').inner_text()
    check(pg.locator('#mMean').is_visible() and tx.startswith(c0) and len(tx) > 20, f'SO shows the meaning of the ayah ({tx[:50]}…)')
    vis = pg.evaluate("(() => { const s = document.querySelector('.mp[data-p=\"' + window.__tl.R.p + '\"]').getBoundingClientRect(), i = document.querySelector('.ay.on i').getBoundingClientRect(); return i.top >= s.top - 1 && i.bottom <= s.bottom + 1; })()")
    check(vis, 'and the ayah stays in sight above it')
    pg.screenshot(path=str(SHOTS / '21-mushaf-meaning.png'))
    pg.locator('#mMeanX').click(); pg.wait_for_timeout(300)
    check(pg.locator('#mMean').is_hidden() and pg.evaluate("window.__tl.set.mean") is False, '✕ hides it again, and that is remembered')
    other = pg.evaluate(f"(() => {{ const x = [...document.querySelectorAll('.mp[data-p=\"{pn}\"] .ay')].find(e => !e.classList.contains('on')), r = x.querySelector('i').getBoundingClientRect(); return [x.dataset.s + ':' + x.dataset.a, r.x + r.width / 2, r.y + r.height / 2]; }})()")
    pg.mouse.move(other[1], other[2]); pg.mouse.down(); pg.wait_for_timeout(650); pg.mouse.up(); pg.wait_for_timeout(400)
    check(pg.locator('#mMeanTx').inner_text().startswith(other[0]) and cur(pg) == c0, f'press and hold shows the meaning of that ayah only, without playing it ({other[0]}, still at {cur(pg)})')
    check(pg.locator('.ay.hold').count() == 1, 'and marks it on the page')
    pg.locator('#mMeanX').click()
    pg.locator('#rOpt').click(); pg.locator('#roMean [data-k=en]').click(); pg.wait_for_timeout(300); pg.locator('#shRead .js-close').click(); pg.wait_for_timeout(300)
    check(pg.locator('#mMeanTx [lang=en]').count() == 1 and pg.locator('#rMeanTx').inner_text() == 'EN', 'the options switch the meaning to English')
    pg.locator('#mMeanX').click()

    pg.locator(f'.mp[data-p="{pn}"] .mb').first.click(position={'x': 120, 'y': 5}); pg.wait_for_timeout(300)
    check(pg.locator('.navbar').is_visible() and pg.locator('#rBar').is_visible(), 'menus set to “Always show” stay')

    pg.locator('#rOpt').click(); pg.locator('#roMode [data-k=list]').click(); pg.locator('#fsUp').click(); pg.locator('#shRead .js-close').click(); pg.wait_for_selector('#rBody .ay')
    check(pg.locator('#rBody .ay').count() == 110 and pg.locator('#mBox').is_hidden(), 'larger text: the surah as a list, at your own size')
    pg.locator('#rBody .ay[data-a="50"]').click(); wait_cur(pg, '18:50', 8); pg.locator('#dPlay').click()
    pg.locator('#rOpt').click(); pg.locator('#roMode [data-k=page]').click(); pg.locator('#shRead .js-close').click(); on_page(299)
    check(R()['p'] == pg.evaluate("Mushaf.pageOf(18, window.__tl.S.cur.a)"), f"back to the printed page of the same ayah ({R()['p']})")
    pg.locator('#rOpt').click(); pg.locator('#roPage').fill('604'); pg.keyboard.press('Enter'); on_page(604)
    check(R()['p'] == 604 and pg.locator('#shRead').is_hidden() and pg.locator('#rNext').is_disabled(), 'go straight to a page number (604, the last one)')
    pg.locator('#rOpt').click(); pg.select_option('#roJuz', '30'); on_page(582)
    check(R()['p'] == 582, 'or to a juz (Juz 30, page 582)')
    wait(pg, "!!navigator.serviceWorker && !!navigator.serviceWorker.controller", 10, 'the service worker')
    for n in (50, 604):
        pg.evaluate(f"window.__tl.goPage({n})"); on_page(n); pg.wait_for_timeout(300)
    ctx.set_offline(True)
    pg.evaluate("window.__tl.goPage(450)"); pg.wait_for_selector('.mp[data-p="450"] [data-again]', timeout=8000)
    check('needs a connection' in pg.locator('.mp[data-p="450"]').inner_text(), 'offline: a page never opened before says it needs a connection')
    for n in range(100, 113):                                       # push page 50 out of memory, so it has to come from the phone's store
        pg.evaluate(f"window.__tl.goPage({n})"); pg.wait_for_timeout(60)
    pg.evaluate("window.__tl.goPage(50)"); on_page(50)
    check(pg.locator('.mp[data-p="50"] canvas').count() == 1, 'offline: a page opened before still opens')
    pg.evaluate("window.__tl.goPage(450)"); pg.wait_for_timeout(400)
    ctx.set_offline(False)
    pg.locator('.mp[data-p="450"] [data-again]').click(); on_page(450)
    check(pg.locator('.mp[data-p="450"] canvas').count() == 1, 'and the missing page loads once you are back online and try again')
    bad = [e for e in pg.errors if '/data/mushaf/' not in str(e) and 'ERR_INTERNET_DISCONNECTED' not in str(e)]
    check(not bad, 'no console errors' + (': ' + str(bad[:2]) if bad else ''))
    ctx.close()
    fit = "(() => { const s = document.querySelector('.mp[data-p=\"440\"]'), v = document.getElementById('vRead'); return { over: s.scrollHeight - s.clientHeight, wide: v.scrollWidth <= v.clientWidth, art: parseInt(document.getElementById('mFlow').style.getPropertyValue('--aw')) }; })()"
    for tag, w, h, most in (('iPhone 15 in Safari', 393, 659, 1), ('iPhone 15 from the home screen', 393, 759, 1), ('iPhone 15 Pro Max in Safari', 430, 739, 1), ('iPhone SE in Safari', 375, 553, 110), ('iPad', 820, 1180, 1), ('computer', 1440, 900, 1)):
        ctx, pg = page(br, w, h, w < 1000)
        pg.locator('.nav[data-v=vRead]').click(); pg.wait_for_timeout(300); pg.evaluate("window.__tl.openMushaf(36, 1)"); pg.wait_for_selector('.mp[data-p="440"] canvas', state='attached')
        pg.locator('.mp[data-p="440"] .ay[data-a="2"] i').first.click(); wait_cur(pg, '36:2', 8); pg.wait_for_timeout(400)
        x = pg.evaluate(fit)
        check(x['over'] <= most and x['wide'], f"{tag} ({w}×{h}): {'the whole page shows at once' if most < 5 else 'the page scrolls a little'} while playing ({x})")
        ctx.close()

    print('21. The menus slide away while you read, and a touch brings them back')
    ctx, pg = page(br, 440, 894, bars=None)
    B = lambda p=pg: p.evaluate("(() => { const r = q => { const e = document.querySelector(q), b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), getComputedStyle(e).visibility]; }, g = r('.mp[data-p=\"' + window.__tl.R.p + '\"] .mpg'); return { page: g.slice(0, 2), top: r('#rBar'), foot: r('#foot'), hid: document.body.classList.contains('nobars') }; })()")
    pg.locator('.nav[data-v=vRead]').click(); pg.evaluate("window.__tl.openMushaf(38, 17)"); on_page(454)
    b0 = B(); check(not b0['hid'] and b0['top'][2] == 'visible' and b0['foot'][2] == 'visible', 'opening Read shows the menus first')
    check(b0['page'][0] >= b0['top'][1] and b0['page'][1] <= b0['foot'][0], f'on a tall phone they cover nothing of the page ({b0})')
    wait(pg, "document.body.classList.contains('nobars')", 5); pg.wait_for_timeout(450)
    b1 = B(); check(b1['top'][1] <= 0 and b1['foot'][0] >= 894 and b1['top'][2] == 'hidden' and b1['foot'][2] == 'hidden', f'then they slide away by themselves ({b1})')
    check(b1['page'] == b0['page'], 'and the page does not move')
    check('touch the page' in pg.locator('#toast').inner_text().lower(), 'the first times, it says how to get them back')
    pg.screenshot(path=str(SHOTS / '24-menus-away.png'))
    pg.touchscreen.tap(220, 400); pg.wait_for_timeout(450)
    b2 = B(); check(not b2['hid'] and b2['top'][0] == 0 and b2['foot'][1] == 894 and cur(pg) is None, f'a touch anywhere, on an ayah too, brings them back and starts nothing ({cur(pg)})')
    pg.touchscreen.tap(220, 400); pg.wait_for_timeout(450)
    check(B()['hid'] and cur(pg) is None, 'another touch sends them away, and starts nothing')
    pg.touchscreen.tap(220, 400); pg.wait_for_timeout(300); check(not B()['hid'], 'and back')
    wait(pg, "document.body.classList.contains('nobars')", 6); check(B()['hid'], 'left alone, they go after a few seconds')
    pg.touchscreen.tap(220, 400); pg.wait_for_timeout(300)
    pg.locator('#rOpt').click(); pg.wait_for_timeout(4600)
    check(not B()['hid'], 'they wait while the options are open')
    check(pg.locator('#roBars [data-k=auto]').get_attribute('aria-pressed') == 'true' and 'press and hold' in pg.locator('#roBarsH').inner_text(), 'the options say how it works')
    pg.screenshot(path=str(SHOTS / '25-menus-options.png'))
    pg.locator('#shRead .js-close').click(); wait(pg, "document.body.classList.contains('nobars')", 10); check(B()['hid'], 'and go once they are closed')
    pg.touchscreen.tap(220, 400); pg.wait_for_timeout(300)
    for _ in range(3):
        pg.locator('#rNext').click(); pg.wait_for_timeout(1700)
    check(not B()['hid'] and pg.evaluate('window.__tl.R.p') == 457, 'they stay while you use them')
    pg.select_option('#rSel', '38'); wait(pg, "document.body.classList.contains('nobars')", 9); check(B()['hid'], 'choosing a surah, then they go')
    cdp = ctx.new_cdp_session(pg)
    def press(x, y, ms):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); pg.wait_for_timeout(ms)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(500)
    mid = lambda a: pg.evaluate(f"(() => {{ const r = document.querySelector('.mp[data-p=\"' + window.__tl.R.p + '\"] .ay[data-a=\"{a}\"] i').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }})()")
    pg.evaluate("window.__tl.openMushaf(38, 17)"); on_page(454)
    if not B()['hid']: pg.touchscreen.tap(220, 400); pg.wait_for_timeout(400)
    p0 = B()['page']; press(*mid(20), 700)
    m = pg.evaluate("(() => { const b = document.getElementById('mMean').getBoundingClientRect(), x = document.getElementById('mMeanX').getBoundingClientRect(), t = document.getElementById('mMeanTx').getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), beside: x.top < t.top + 12 }; })()")
    check(pg.locator('#mMeanTx').inner_text().startswith('38:20') and pg.locator('#mMeanPlay').is_visible() and cur(pg) is None and B()['hid'], f'press and hold an ayah: its meaning and “Play from here”, menus still away ({m})')
    check(B()['page'] == p0 and m['bottom'] == 894 and m['beside'], 'the page stays where it is')
    pg.screenshot(path=str(SHOTS / '26-hold.png'))
    pg.touchscreen.tap(220, 300); pg.wait_for_timeout(300)
    check(pg.locator('#mMean').is_hidden() and B()['hid'], 'a touch puts the meaning away')
    press(*mid(26), 700)
    m = pg.evaluate("(() => { const b = document.getElementById('mMean').getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; })()")
    check(m[0] == 0 and m[1] < mid(26)[1], f'for an ayah at the foot of the page the meaning opens at the top, so the ayah stays in sight ({m})')
    pg.touchscreen.tap(220, 500); pg.wait_for_timeout(300)
    press(*mid(20), 700); pg.locator('#mMeanPlay').click(); wait_cur(pg, '38:20', 8); pg.wait_for_timeout(300)
    check(cur(pg) in ('38:20', '38:21') and pg.locator('#mMean').is_hidden() and B()['hid'] and B()['page'] == p0, f'Play from here plays it, and the page is still in the same place ({cur(pg)})')
    c0 = cur(pg); pg.touchscreen.tap(220, 180); pg.wait_for_timeout(400); pg.touchscreen.tap(220, 180); pg.wait_for_timeout(400)
    check(pg.evaluate('window.__tl.S.want') and pg.evaluate('window.__tl.S.cur.a') >= int(c0.split(':')[1]), 'touching the page while it plays never makes it jump back')
    pg.touchscreen.tap(220, 180); pg.wait_for_timeout(400); b3 = B()
    check(b3['page'] == p0 and b3['page'][1] <= b3['foot'][0], f'with the mini player there, still nothing covered ({b3})')
    pg.locator('#dPlay').click(); check(pg.evaluate('window.__tl.S.want') is False, 'pause from the menus')
    def swipe(x0, x1, y=400):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y}]})
        for i in range(1, 13):
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * i / 12, 'y': y}]}); pg.wait_for_timeout(12)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(900)
    if B()['hid']: pg.touchscreen.tap(220, 180); pg.wait_for_timeout(300)
    n = pg.evaluate('window.__tl.R.p'); swipe(80, 380)
    check(pg.evaluate('window.__tl.R.p') == n + 1 and B()['hid'], 'turning the page with a finger sends them away')
    pg.touchscreen.tap(220, 180); pg.wait_for_timeout(300); pg.locator('#rMean').click(); pg.wait_for_timeout(500)
    v = pg.evaluate("(() => { const m = document.getElementById('mMean').getBoundingClientRect(), f = document.getElementById('foot').getBoundingClientRect(); return [Math.round(m.bottom), Math.round(f.top)]; })()")
    check(v[0] <= v[1] + 1, f'the meaning strip stands above the menus ({v})')
    pg.touchscreen.tap(220, 180); pg.wait_for_timeout(500)
    check(pg.evaluate("Math.round(document.getElementById('mMean').getBoundingClientRect().bottom)") == 894, 'and comes down when they go')
    pg.locator('#mMeanX').click(); pg.wait_for_timeout(200)
    if B()['hid']: pg.touchscreen.tap(220, 180); pg.wait_for_timeout(300)
    pg.locator('#rOpt').click(); pg.locator('#roMode [data-k=list]').click(); pg.locator('#shRead .js-close').click(); pg.wait_for_selector('#rBody .ay'); pg.wait_for_timeout(300)
    pg.locator('#rList').evaluate('e => e.scrollTop = 0'); pg.wait_for_timeout(200)
    y = pg.evaluate("[document.getElementById('rBar').getBoundingClientRect().bottom, document.querySelector('#rBody').getBoundingClientRect().top]")
    check(y[1] >= y[0], f'larger text starts below the menus ({y})')
    c0 = cur(pg)
    if B2 := pg.evaluate("document.body.classList.contains('nobars')"): pg.touchscreen.tap(220, 400); pg.wait_for_timeout(300)
    pg.locator('#rBody .ay').nth(1).locator('.ar').tap(); pg.wait_for_timeout(300)
    check(pg.evaluate("document.body.classList.contains('nobars')") and cur(pg) == c0, 'there too a touch only moves the menus')
    pg.locator('#rBody .ay').nth(1).locator('[data-from]').tap(); pg.wait_for_timeout(900)
    check(cur(pg) != c0 and pg.evaluate('window.__tl.S.cur.a') in (2, 3), f'and ▶ beside an ayah plays from it ({cur(pg)})')
    pg.touchscreen.tap(220, 400); pg.wait_for_timeout(300); pg.locator('.nav[data-v=vPlay]').click(); pg.wait_for_timeout(5000)
    check(pg.locator('.navbar').is_visible() and not pg.evaluate("document.body.classList.contains('nobars') || document.body.classList.contains('rauto')"), 'outside Read the bottom menu always stays')
    pg.locator('.nav[data-v=vRead]').click(); pg.locator('#rOpt').click(); pg.locator('#roMode [data-k=page]').click(); pg.locator('#roBars [data-k=on]').click(); pg.locator('#shRead .js-close').click(); pg.wait_for_timeout(5000)
    b4 = pg.evaluate("(() => { const m = document.getElementById('mBox').getBoundingClientRect(); return [document.body.classList.contains('nobars'), m.top >= document.getElementById('rBar').getBoundingClientRect().bottom - 1, m.bottom <= document.getElementById('foot').getBoundingClientRect().top + 1]; })()")
    check(b4 == [False, True, True], f'“Always show” keeps them in place, with the page between them ({b4})')
    pg.reload(); pg.wait_for_function('window.__tl'); check(pg.evaluate('window.__tl.set.bars') == 'on', 'and is remembered')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()
    for tag, w, h in (('iPhone SE in Safari', 375, 553), ('iPhone 15 in Safari', 393, 659), ('iPhone 15 from the home screen', 393, 759), ('iPad', 820, 1180), ('small phone on its side', 667, 330)):
        ctx, pg = page(br, w, h, bars=None)
        pg.locator('.nav[data-v=vRead]').click(); pg.wait_for_timeout(300); pg.evaluate("window.__tl.openMushaf(36, 1)"); pg.wait_for_selector('.mp[data-p="440"] canvas', state='attached')
        wait(pg, "document.body.classList.contains('nobars')", 5); pg.wait_for_timeout(400)
        x = pg.evaluate(fit); most = 900 if h < 400 else 1
        check(x['over'] <= most and x['wide'], f"{tag} ({w}×{h}): with the menus away {'the page scrolls' if most > 1 else 'the whole page shows at once'} ({x})")
        pg.touchscreen.tap(w // 2, h // 2); pg.wait_for_timeout(400); check(pg.locator('.navbar').is_visible() and not pg.errors, f'{tag}: a touch brings them back')
        ctx.close()
    ctx, pg = page(br, 1280, 860, False, bars=None)
    pg.locator('.nav[data-v=vRead]').click(); pg.wait_for_timeout(3400)
    check(pg.evaluate('window.__tl.set.bars') == 'on' and pg.locator('.navbar').is_visible(), 'on a computer the menus stay unless you ask')
    pg.locator('#rOpt').click(); pg.locator('#roBars [data-k=auto]').click(); pg.locator('#shRead .js-close').click(); pg.locator('#mFlow').click(position={'x': 30, 'y': 400}); pg.wait_for_timeout(400)
    check(pg.evaluate("document.body.classList.contains('nobars')"), 'and there they can be made to hide too')
    pg.keyboard.press('Tab'); pg.wait_for_timeout(350); check(not pg.evaluate("document.body.classList.contains('nobars')"), 'the Tab key brings them back')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()

    print('19. Continuous play: this surah only, on to the end, or up to a chosen ayah')
    ctx, pg = page(br)
    pg.locator('.nav[data-v=vSurah]').click()
    pg.locator('#sList [data-play="36"]').click(); pg.wait_for_timeout(200)
    opts = pg.locator('#plPick b').all_inner_texts()
    check(opts == ['This surah only', 'Keep going'] and cur(pg) is None, f'choosing Ya-Sin asks how far to play ({opts})')
    pg.screenshot(path=str(SHOTS / '23-play-from.png'))
    pg.locator('#plPick button').nth(1).click(); wait_cur(pg, '36:1', 10)
    mx = pg.evaluate("(() => { const m = window.__tl.S.mix; return [m.name, m.items.length, m.items[0].s, m.items[m.items.length - 1].s, m.loop]; })()")
    check(mx == ['Ya-Sin → end of the mushaf', 79, 36, 114, False], f'Keep going: Ya-Sin to An-Nas ({mx})')
    pg.locator('.nav[data-v=vPlay]').click(); pg.locator('#skip').click(); wait_cur(pg, '37:0', 8)
    check(cur(pg) in ('37:0', '37:1'), f'Skip goes to the next surah ({cur(pg)})')
    pg.locator('#play').click()

    def pick(s):
        pg.locator('.nav[data-v=vSurah]').click(); pg.locator(f'#sList [data-play="{s}"]').click(); pg.wait_for_timeout(150)
    pick(112); m0 = mark(pg); pg.locator('#plPick button').nth(1).click()
    wait(pg, "window.__tl.S.ended", 40, 'the end of the mushaf')
    seq = tracks(pg, m0)
    want = ['112:0', '112:1', '112:2', '112:3', '112:4', '113:0', '113:1', '113:2', '113:3', '113:4', '113:5', '114:0', '114:1', '114:2', '114:3', '114:4', '114:5', '114:6']
    check(seq == want, f'Al-Ikhlas runs on into Al-Falaq and An-Nas, then stops at the end ({len(seq)} of {len(want)} in order)')
    pick(112); m0 = mark(pg); pg.locator('#plPick button').first.click(); wait(pg, "window.__tl.S.ended", 20)
    check(tracks(pg, m0) == want[:5], f'This surah only stops after it ({tracks(pg, m0)})')
    pick(111)
    check(pg.locator('#plTo option').first.get_attribute('value') == '111', 'you cannot stop before you start')
    pg.select_option('#plFrom', '4'); pg.select_option('#plTo', '111'); pg.wait_for_timeout(50)
    check(pg.locator('#plToA option').first.get_attribute('value') == '4', 'nor at an earlier ayah')
    pg.select_option('#plTo', '113'); pg.select_option('#plToA', '2'); pg.wait_for_timeout(50)
    sm = pg.locator('#plSum').inner_text()
    check(sm == 'Al-Masad 111:4 to Al-Falaq 113:2: 3 surahs, 8 ayahs, pages 603 to 604.', f'it says what will play ({sm})')
    m0 = mark(pg); pg.locator('#plGo').click(); wait(pg, "window.__tl.S.ended", 25)
    seq = tracks(pg, m0)
    check(seq == ['111:4', '111:5', '112:0', '112:1', '112:2', '112:3', '112:4', '113:0', '113:1', '113:2'], f'from 111:4 it stops exactly at 113:2 ({seq})')
    pg.locator('.nav[data-v=vRead]').click(); pg.wait_for_timeout(300); pg.evaluate("window.__tl.openMushaf(112, 1)"); pg.wait_for_selector('.mp[data-p="604"] .ay i')
    pg.locator('#rPlay').click(); pg.wait_for_timeout(200)
    opts = pg.locator('#plPick b').all_inner_texts()
    check(opts == ['This page only', 'Keep going'] and pg.locator('#shPlayT').inner_text() == 'Page 604', f'the play key on a page: {opts}')
    pg.select_option('#plTo', '114'); pg.select_option('#plToA', '2'); pg.locator('#plGo').click(); wait_cur(pg, '112:1', 8)
    pg.locator('.mp[data-p="604"] .ay[data-s="113"][data-a="5"] i').first.click(); m0 = mark(pg); wait(pg, "window.__tl.S.ended", 15)
    check(pg.evaluate("(() => { const i = window.__tl.S.mix.items; return i[i.length - 1].s + ':' + i[i.length - 1].b; })()") == '114:2' and cur(pg) == '114:2', 'tapping another ayah on the way keeps the stopping point you chose')
    pg.locator('#rOpt').click(); pg.locator('#roCont [data-k=surah]').click(); pg.locator('#shRead .js-close').click()
    pg.locator('.mp[data-p="604"] .ay[data-s="113"][data-a="4"] i').first.click(); wait_cur(pg, '113:4', 8); wait(pg, "window.__tl.S.ended", 15)
    check(cur(pg) == '113:5', 'or set a tap to stop at the end of the surah')
    pg.locator('.nav[data-v=vSurah]').click(); pg.locator('#sChips [data-f=juz]').click(); pg.locator('#sList [data-juz="30"]').click(); pg.wait_for_timeout(150)
    check(pg.locator('#plPick b').all_inner_texts() == ['This juz only'], 'a juz can be played alone')
    pg.locator('#shPlay .js-close').click(); pg.locator('#sList [data-juz="29"]').click(); pg.wait_for_timeout(150); pg.locator('#plPick button').first.click(); wait_cur(pg, '67:1', 8)
    mx = pg.evaluate("(() => { const m = window.__tl.S.mix; return [m.items.length, m.items[0].s, m.items[m.items.length - 1].s]; })()")
    check(mx == [11, 67, 77], f'Juz 29: Al-Mulk to Al-Mursalat ({mx})')
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300); pg.locator('#dPlay').click(); pg.wait_for_timeout(600)
    check(pg.evaluate("window.__tl.S.mix.items.length") == 11 and cur(pg).startswith('67:'), f'closing the app keeps the place and the stopping point ({cur(pg)})')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()

    print('20. Favourites: the buttons on the player are each person\'s own')
    FAV = 'window.__tl.favsNow.map(id => window.__tl.mixesNow.find(m => m.id === id).name)'
    ctx, pg = page(br, favs=None)
    pre = pg.locator('#presets .pre')
    check(pre.count() == 1 and 'Add your favourites' in pre.first.inner_text() and pg.evaluate(FAV) == [], f'a new visitor: no buttons, only an invitation to add some ({pre.all_inner_texts()})')
    check('As-Saffat' not in pg.locator('#vPlay').inner_text(), 'nobody else\'s mix is on the player')
    pg.screenshot(path=str(SHOTS / '30-fav-empty.png'))
    pg.locator('#play').click(); wait_cur(pg, '1:1', 8)
    check(cur(pg) == '1:1' and pg.evaluate("window.__tl.S.mix.items.length") == 114, f'Play with nothing chosen: the mushaf from Al-Fatiha, going on ({cur(pg)})')
    pre.first.click(); pg.wait_for_timeout(200)
    check(pg.locator('#shFav').is_visible() and pg.locator('#fvNow').is_visible() and 'Al-Fatiha' in pg.locator('#fvNowN').inner_text(), '“+” opens the favourites sheet, and offers what is playing now')
    pg.screenshot(path=str(SHOTS / '31-fav-sheet.png'))
    pg.select_option('#fvSurah', '36'); pg.wait_for_timeout(150)
    check(pg.evaluate(FAV) == ['Ya-Sin'] and 'P1' in pg.locator('#toast').inner_text(), f"a surah in one tap ({pg.locator('#toast').inner_text()})")
    pg.select_option('#fvSurah', '36'); pg.wait_for_timeout(150)
    check(pg.evaluate(FAV) == ['Ya-Sin'] and 'already p1' in pg.locator('#toast').inner_text().lower(), 'the same surah twice is not added twice')
    pg.select_option('#fvSurah', '18'); pg.wait_for_timeout(150)
    check(pg.evaluate('window.__tl.favsNow')[1] == 'kahf', 'Al-Kahf uses the ready-made one, no copy')
    pg.locator('#fvNew').click(); pg.wait_for_timeout(200)
    check(pg.locator('#mxFav').is_checked(), 'a new mix is a favourite unless you untick it')
    pg.locator('#mxName').fill('My night mix'); pg.select_option('#aS', '67'); pg.locator('#aGo').click(); pg.select_option('#aS', '32'); pg.locator('#aGo').click()
    pg.locator('#mxSave').click(); pg.wait_for_timeout(200)
    check(pg.evaluate(FAV) == ['Ya-Sin', 'Al-Kahf', 'My night mix'] and pre.count() == 4, f'the buttons appear as they are made ({pre.all_inner_texts()})')
    pg.screenshot(path=str(SHOTS / '32-fav-three.png'))
    pre.nth(2).click(); wait_cur(pg, '67:1', 8)
    check(cur(pg) == '67:1' and 'p3 my night mix' in pg.locator('#lMix').inner_text().lower(), f"P3 plays it ({pg.locator('#lMix').inner_text()})")
    pg.locator('#kRand').click(); pg.locator('#rSave').click(); pg.wait_for_timeout(150)
    check(pg.evaluate('window.__tl.favsNow')[3] == 'rand-ayah' and 'P4' in pg.locator('#toast').inner_text(), f"Random: Add to favourites, using the ready-made one when it is the same ({pg.evaluate(FAV)[3]})")
    pg.locator('#shRand .js-close').click()
    pg.locator('.nav[data-v=vSurah]').click(); pg.locator('#sList [data-play="55"]').click(); pg.locator('#plFav').click(); pg.wait_for_timeout(150)
    check(pg.evaluate(FAV)[4] == 'Ar-Rahman', 'a surah\'s sheet: Add to favourites')
    pg.locator('.nav[data-v=vMix]').click(); pg.wait_for_timeout(200)
    heads = pg.locator('#mList h2').all_inner_texts()
    check([h.lower() for h in heads] == ['your favourites', 'ready-made mixes'], f'Mixes: yours apart from the ready-made ones ({heads})')
    pg.screenshot(path=str(SHOTS / '33-fav-mixes.png'), full_page=False)
    pg.locator('#mList [data-up="4"]').click()
    check(pg.evaluate(FAV)[3] == 'Ar-Rahman', '↑ moves a favourite up one button')
    pg.locator('#mList [data-g=fav] [data-fav]').nth(4).click(); pg.wait_for_timeout(100)
    check(len(pg.evaluate(FAV)) == 4 and pg.locator('#mList [data-g=ready] [data-fav=rand-ayah]').count() == 1, 'its star takes it off the player, and it stays in Mixes')
    pg.locator('#mList [data-g=fav] [data-fav]').nth(2).click(); pg.wait_for_timeout(100)
    check(pg.locator('#mList h2').all_inner_texts()[1].lower() == 'your other mixes' and 'My night mix' in pg.locator('#mList [data-g=mine]').inner_text(), 'a mix of your own that is off the player is under “Your other mixes”')
    pg.locator('#mList [data-g=mine] [data-fav]').first.click(); pg.wait_for_timeout(100)
    for x in ('saffat-qaf', 'amma', 'kursi', 'quls'):
        pg.locator(f'#mList [data-fav="{x}"]').click()
    pg.wait_for_timeout(100)
    check(len(pg.evaluate(FAV)) == 8 and pre.count() == 8 and pg.locator('#presets .add').count() == 0, 'eight at most: the “+” goes when they are all taken')
    pg.locator('#mList [data-fav="rand-ayah"]').click(); pg.wait_for_timeout(100)
    check(len(pg.evaluate(FAV)) == 8 and 'taken' in pg.locator('#toast').inner_text().lower(), f"a ninth is refused, and says why ({pg.locator('#toast').inner_text()})")
    pg.locator('#newMix').click(); pg.wait_for_timeout(150)
    check(pg.locator('#mxFav').is_disabled() and not pg.locator('#mxFav').is_checked(), 'a new mix can still be made: it is kept in Mixes')
    pg.locator('#shMix .js-close').click()
    pg.locator('#mList [data-g=fav] [data-edit]').nth(3).click(); pg.locator('#mxDel').click(); pg.locator('#mxDel').click(); pg.wait_for_timeout(200)
    check('My night mix' not in pg.evaluate(FAV) and len(pg.evaluate(FAV)) == 7, 'deleting a mix empties its button')
    want = pg.evaluate(FAV)
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    check(pg.evaluate(FAV) == want, f'they are still there next time ({want})')
    pg.locator('.nav[data-v=vPlay]').click(); pg.locator('#kInfo').click(); pg.wait_for_timeout(150)
    code = pg.locator('#bkText').input_value()
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()

    ctx, pg = page(br, favs=None)
    pg.locator('#kInfo').click(); pg.locator('#bkText').fill(code); pg.locator('#bkLoad').click(); pg.wait_for_timeout(200)
    check(pg.evaluate(FAV) == want, f'another phone, with the backup code: the same buttons in the same order ({pg.evaluate(FAV)})')
    pg.locator('#bkText').fill(code); pg.locator('#bkLoad').click(); pg.wait_for_timeout(200)
    check(pg.evaluate(FAV) == want, 'and loading it twice changes nothing')
    ctx.close()
    ctx, pg = page(br, favs=None)
    pg.locator('#kInfo').click(); pg.locator('#bkText').fill(json.dumps([{'name': 'From before', 'items': [{'k': 's', 's': 19}]}])); pg.locator('#bkLoad').click(); pg.wait_for_timeout(200)
    check(pg.evaluate(FAV) == ['From before'], 'a code from before favourites: your own mixes in it become favourites')
    pg.locator('#shInfo .js-close').click()
    pg.evaluate("window.__tl.startMix({ id: 'adhoc', name: '36 Ya-Sin', items: [{ k: 's', s: 36 }] })"); wait_cur(pg, '36:1', 8)
    pg.locator('#presets .add').click(); pg.locator('#fvNow').click(); pg.wait_for_timeout(200)
    check(pg.evaluate(FAV) == ['From before', 'Ya-Sin'] and not pg.locator('#shFav').is_visible() and pg.evaluate('window.__tl.S.want'), '“Playing now” becomes a favourite, and goes on playing')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()

    old = """(() => { const S = window.__tl.mixesNow.map(m => JSON.parse(JSON.stringify(m))), own = (id, name, s) => ({ id, name, items: s.map(x => ({ k: 's', s: x })), order: 'fwd', loop: false, rec: '' });
      %s; localStorage.setItem('tl.mixes', JSON.stringify(S)); localStorage.setItem('tl.starters', JSON.stringify(S.map(m => m.id))); localStorage.removeItem('tl.favs'); })()"""
    for what, change, expect in (
            ('someone who made two mixes', "S.push(own('mA', 'Fajr', [36, 67]), own('mB', 'Isha', [32]))", ['Fajr', 'Isha']),
            ('someone who moved their mix, and Al-Kahf, to the top', "S.unshift(own('mA', 'Fajr', [36, 67])); S.splice(1, 0, S.splice(S.findIndex(m => m.id === 'kahf'), 1)[0])", ['Fajr', 'Al-Kahf']),
            ('someone who edited a ready-made mix', "S.find(m => m.id === 'amma').items.push({ k: 's', s: 36 })", ['Juz Amma shuffle']),
            ('someone who only pressed the Order key on a ready-made mix', "S[0].order = 'shuf'", [])):
        ctx, pg = page(br, favs=None)
        pg.evaluate(old % change); pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
        n = pg.evaluate('window.__tl.mixesNow.length')
        check(pg.evaluate(FAV) == expect and n >= 13, f'updating the app: {what} keeps {expect or "no buttons"}, and every mix is still in Mixes ({n})')
        check(not pg.errors, 'no errors')
        ctx.close()
    for w, h in ((375, 553), (320, 568), (393, 659)):
        for ids in ([], ['kahf'], F8[:5]):
            ctx, pg = page(br, w, h, favs=ids, ua=UA15)
            r = pg.evaluate("(() => { const v = document.getElementById('vPlay'), a = document.querySelector('#presets .add'), t = a.querySelector('.nm'); return { h: [v.scrollHeight, v.clientHeight], win: document.getElementById('mushaf').clientHeight, cut: t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1, box: a.getBoundingClientRect().height }; })()")
            check((w == 320 or r['h'][0] <= r['h'][1] + 1) and not r['cut'] and r['box'] >= 44, f"{w}×{h}, {len(ids)} favourites: fits, and the “+” reads in full ({r})")
            ctx.close()

    print('22. Page colours, and the names in red and green')
    ctx, pg = page(br, 390, 844)
    var = lambda n, q=':root': pg.evaluate("([n, q]) => getComputedStyle(q === ':root' ? document.documentElement : document.querySelector(q)).getPropertyValue('--' + n).trim()", [n, q])
    # pixels of the page near a colour
    near = """([p, hex]) => { const c = document.querySelector(`.mp[data-p="${p}"] canvas`), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, w = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - w[0]) + Math.abs(d[i + 1] - w[1]) + Math.abs(d[i + 2] - w[2]) < 24) n++; return n; }"""
    pg.evaluate("window.__tl.startMix({ id: 'adhoc', name: 'x', items: [{ k: 'r', s: 6, a: 84, b: 90 }] })"); wait_cur(pg, '6:84', 8); pg.evaluate('window.__tl.S.want = false; window.__tl.au.pause()')
    wait(pg, "document.querySelector('#mushaf .ar')", 8)
    np = pg.locator('#mushaf .np').all_inner_texts()
    check(len(np) == 9 and pg.locator('#mushaf .na').count() == 0, f'the player: nine prophets in 6:84 ({len(np)})')
    check(pg.locator('#mushaf .ar').inner_text().startswith(pg.evaluate("fetch('data/text/006.json').then(r => r.json()).then(d => d.ar[83])")), 'the letters of the ayah are untouched')
    pg.locator('.nav[data-v=vRead]').click(); on_page(138)
    red, green = pg.evaluate(near, [138, '#b3121d']), pg.evaluate(near, [138, '#0a6e35'])
    check(red > 300 and green > 3000, f'the printed page: Allah in red, the prophets in green ({red}, {green} pixels)')
    pg.locator('#rOpt').click(); pg.wait_for_timeout(150)
    names = [x.strip() for x in pg.locator('#roPaper .chip').all_inner_texts()]
    check(len(names) == 10 and names[0] == 'Blue' and names[-1] == 'By juz' and pg.locator('#roPaper [data-k=blue]').get_attribute('aria-pressed') == 'true', f'ten colours to choose from ({names})')
    seen = {}
    for k in ('green', 'wine', 'old', 'sea', 'rose', 'lilac', 'white', 'night'):
        pg.locator(f'#roPaper [data-k={k}]').click(); pg.wait_for_timeout(120)
        seen[k] = (var('ivory', '.mp[data-p="138"]'), var('ivory')); r, g = pg.evaluate(near, [138, var('allah')]), pg.evaluate(near, [138, var('prophet')])
        check(seen[k][0] == seen[k][1] and r > 300 and g > 3000 and pg.evaluate(near, [138, var('mink')]) > 9000, f'{k}: paper, text and names all change ({seen[k][0]}, {r}, {g})')
    check(len({v[0] for v in seen.values()}) == 8, 'eight different papers')
    pg.screenshot(path=str(SHOTS / '34-papers.png'))
    pg.locator('#roNames [data-k=off]').click(); pg.wait_for_timeout(120)
    check(pg.evaluate(near, [138, var('allah')]) == 0 and pg.evaluate(near, [138, var('prophet')]) == 0, 'The names, Plain: one colour of text')
    pg.locator('#roNames [data-k=on]').click(); pg.locator('#shRead .js-close').click()
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(300)
    check(pg.evaluate('[window.__tl.set.paper, window.__tl.set.names]') == ['night', True] and var('ivory') == '#10151f', 'remembered on this phone')
    pg.locator('.nav[data-v=vPlay]').click(); check(pg.evaluate("getComputedStyle(document.querySelector('#mushaf .ar') || document.querySelector('#mushaf')).color") == 'rgb(236, 228, 208)', 'the ayah window on the player takes the same colour')
    pg.screenshot(path=str(SHOTS / '35-night-player.png'))
    pg.locator('.nav[data-v=vRead]').click(); pg.locator('#rOpt').click(); pg.locator('#roPaper [data-k=juz]').click(); pg.locator('#shRead .js-close').click()
    got = []
    for n in (5, 22, 45, 65, 82, 102, 125, 145):
        pg.evaluate(f'window.__tl.goPage({n})'); on_page(n); got.append(var('ivory', f'.mp[data-p="{n}"]')); assert_root = var('ivory')
        if assert_root != got[-1]: check(False, f'page {n}: the rest of the app follows')
    check(len(set(got[:7])) == 7 and got[7] == got[0], f'By juz: seven colours, then round again ({got})')
    pg.evaluate("window.__tl.set.paper = 'nonsense'"); pg.evaluate('window.__tl.goPage(3)'); on_page(3); check(var('ivory') == '#fbf6e9', 'an unknown colour falls back to blue')
    pg.locator('#rOpt').click(); pg.locator('#roPaper [data-k=blue]').click(); pg.locator('#roMode [data-k=list]').click(); pg.locator('#shRead .js-close').click(); pg.select_option('#rSel', '2'); pg.wait_for_timeout(700)
    check(pg.locator('#rBody .na').count() == 283 and pg.locator('#rBody .basm .na').count() == 1, f"larger text: Allah 282 times in Al-Baqarah, and in its basmala ({pg.locator('#rBody .na').count()})")
    check(pg.locator('#rBody [data-a="7"] .ar').inner_text().startswith(pg.evaluate("fetch('data/text/002.json').then(r => r.json()).then(d => d.ar[6])")), 'and there too no letter changes')
    check(not pg.errors, 'no console errors' + (': ' + str(pg.errors[:2]) if pg.errors else ''))
    ctx.close()
    ctx, pg = page(br, 320, 568)
    pg.locator('.nav[data-v=vRead]').click(); pg.locator('#rOpt').click(); pg.wait_for_timeout(200)
    x = pg.evaluate("[...document.querySelectorAll('#roPaper .chip')].map(b => [b.scrollWidth <= b.clientWidth + 1, Math.round(b.getBoundingClientRect().height)])")
    check(all(a and b >= 44 for a, b in x), f'the smallest phone: every colour name fits ({x[:3]})')
    ctx.close()

    ctx, pg = page(br, 360, 740)
    pg.locator('#kRuq').click(); pg.wait_for_timeout(1200)
    w = pg.evaluate("(() => { const v = document.getElementById('vPlay'); return [v.scrollWidth, v.clientWidth]; })()")
    check(w[0] <= w[1] + 1, f'360 px phone fits ({w})')
    pg.screenshot(path=str(SHOTS / '06-360.png'))
    ctx.close()
    ctx, pg = page(br, 1280, 860, False)
    pg.locator('#presets .pre').first.click(); pg.wait_for_timeout(1500)
    pg.screenshot(path=str(SHOTS / '07-desktop.png'))
    pg.keyboard.press('Space'); pg.wait_for_timeout(200)
    check(pg.evaluate('window.__tl.S.want') is False, 'desktop: Space pauses')
    ctx.close()
    br.close()

print(f'\n{passed} passed, {len(problems)} failed')
for x in problems:
    print('  -', x)
sys.exit(1 if problems else 0)
