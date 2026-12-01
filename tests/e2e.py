"""End-to-end test in headless Chromium. Recitation audio is simulated: every request to EveryAyah or the
Al Quran Cloud CDN gets a short local tone, and the test records which files the app asked for.

Usage: python3 tests/e2e.py <base-url> <tone.mp3> <screenshot-dir>
       (serve the app first, e.g. python3 -m http.server 8765 --bind 127.0.0.1)"""
import json
import re
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE, TONE, SHOTS = sys.argv[1].rstrip('/'), Path(sys.argv[2]).read_bytes(), Path(sys.argv[3])
SHOTS.mkdir(parents=True, exist_ok=True)
asked, fail_rules, problems = [], [], []
passed = 0


def check(cond, what):
    global passed
    if cond:
        passed += 1
        print('  ok  ', what)
    else:
        problems.append(what)
        print('  FAIL', what)


def audio_route(route):
    url = route.request.url
    asked.append(url)
    if any(re.search(p, url) for p in fail_rules):
        route.fulfill(status=404, body='not found')
    else:
        route.fulfill(status=200, body=TONE, headers={'Content-Type': 'audio/mpeg', 'Access-Control-Allow-Origin': '*'})


def cur(pg):
    return pg.evaluate('(() => { const t = window.__tl.S.cur; return t ? [t.s, t.a, t.rec] : null })()')


def wait_for(pg, js, timeout=15, what=''):
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate(js):
            return True
        time.sleep(0.1)
    print('    (timed out waiting for', what or js, ')')
    return False


def files_since(n):
    return [re.sub(r'^https://', '', u) for u in asked[n:]]


with sync_playwright() as p:
    br = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    ctx = br.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    ctx.route(re.compile(r'https://(everyayah\.com|cdn\.islamic\.network)/.*'), audio_route)
    pg = ctx.new_page()
    console = []
    pg.on('console', lambda m: console.append((m.type, m.text, (m.location or {}).get('url', ''))))
    pg.on('pageerror', lambda e: console.append(('pageerror', str(e), '')))
    pg.goto(BASE + '/?test=1')
    pg.wait_for_function('window.__tl')
    pg.wait_for_timeout(600)

    print('1. first start')
    check(pg.locator('#presets .pre').count() == 8, '8 presets shown')
    check('As-Saffat' in pg.locator('#presets .pre').first.inner_text(), 'P1 is As-Saffat ⇄ Qaf')
    check(pg.locator('#lStatT').inner_text().lower() == 'ready', 'LCD says Ready')
    pg.screenshot(path=str(SHOTS / '01-idle-phone.png'))

    print('2. As-Saffat ⇄ Qaf: basmala, ayahs advance on their own, Skip, both ways')
    n0 = len(asked)
    pg.locator('#presets .pre').first.click()
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 37 && t.a >= 3 })()', 20, 'auto-advance to 37:3')
    f = files_since(n0)
    check(f[0] == 'everyayah.com/data/Alafasy_128kbps/001001.mp3', 'first file is the basmala (001001) by Alafasy')
    check('everyayah.com/data/Alafasy_128kbps/037001.mp3' in f and 'everyayah.com/data/Alafasy_128kbps/037002.mp3' in f, 'then 37:1 and 37:2')
    check(cur(pg)[0] == 37 and cur(pg)[1] >= 3, f'ayahs advance on their own (now {cur(pg)})')
    check(pg.locator('#lStatT').inner_text().lower() in ('playing', 'loading'), 'LCD shows Playing')
    check(pg.locator('#lMix').inner_text().upper().startswith('P1 AS-SAFFAT'), 'LCD names the mix')
    ar = pg.locator('#mushaf .ar').inner_text()
    check(len(ar) > 5 and re.search('[؀-ۿ]', ar) is not None, 'Arabic ayah shown')
    check(len(pg.locator('#mushaf .tr').inner_text()) > 5, 'Somali translation shown')
    pg.screenshot(path=str(SHOTS / '02-playing-phone.png'))
    pg.locator('#skip').click()
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 50 })()', 10, 'skip to Qaf')
    check(cur(pg)[0] == 50 and cur(pg)[1] in (0, 1), f'Skip jumps to Qaf ({cur(pg)})')
    pg.locator('#skip').click()
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 50 && t.a <= 1 && window.__tl.S.eng.cycle === 0 && window.__tl.S.eng.pi === 3 })()', 10, 'vice versa round')
    check(cur(pg)[0] == 50, 'then vice versa: Qaf again first')
    pg.locator('#skip').click()
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 37 })()', 10, 'then As-Saffat')
    check(cur(pg)[0] == 37, 'then As-Saffat (loop carries on)')

    print('3. translation key, order key, loop key, sleep key, light key')
    pg.locator('#kLang').click(); pg.wait_for_timeout(300)
    check(pg.locator('#langTx').inner_text() == 'EN' and pg.locator('#mushaf .tr[lang=en]').count() == 1, 'Text: English')
    pg.locator('#kLang').click(); pg.wait_for_timeout(300)
    check(pg.locator('#mushaf .tr').count() == 2, 'Text: Somali + English')
    pg.locator('#kLang').click(); pg.wait_for_timeout(300)
    check(pg.locator('#mushaf .tr').count() == 0, 'Text: Arabic only')
    pg.locator('#kLang').click()
    pg.locator('#order').click(); pg.wait_for_timeout(200)
    check(pg.evaluate('window.__tl.S.mix.order') == 'shuf' and pg.evaluate('window.__tl.mixes[0].order') == 'shuf', 'Order: both ways → shuffle (saved)')
    for _ in range(3):
        pg.locator('#order').click()
    check(pg.evaluate('window.__tl.mixes[0].order') == 'both', 'Order cycles back to Both ways')
    pg.locator('#kLoop').click()
    check(pg.evaluate('window.__tl.S.eng.mix.loop') is False, 'Loop off')
    pg.locator('#kLoop').click()
    check(pg.evaluate('window.__tl.S.eng.mix.loop') is True, 'Loop on again')
    pg.locator('#kSleep').click()
    check(pg.locator('#sleepLbl').inner_text() == '15M' or pg.locator('#sleepLbl').inner_text().lower() == '15m', 'Sleep 15 minutes')
    for _ in range(5):
        pg.locator('#kSleep').click()
    check(pg.locator('#sleepLbl').inner_text().lower() == 'sleep', 'Sleep off after a full cycle')
    pg.locator('#kLight').click()
    check(pg.evaluate("document.documentElement.getAttribute('data-light')") == 'amber', 'Light: amber')
    pg.screenshot(path=str(SHOTS / '03-amber-phone.png'))
    pg.locator('#kLight').click()

    print('4. a file that fails moves to the next source; a missing ayah is skipped')
    fail_rules[:] = [r'Alafasy_128kbps/037020', r'Alafasy_64kbps/037020', r'Alafasy_(128|64)kbps/037021', r'cdn\.islamic\.network/quran/audio/\d+/ar\.alafasy/' + str(sum([7,286,200,124,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83]) + 21) + r'\.mp3']
    n0 = len(asked)
    pg.evaluate("(() => { const S = window.__tl.S; S.eng.restore(S.eng.save(), 37, 19, 'alafasy'); S.hist.length = S.hi + 1; })()")
    pg.locator('#next').click()
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 37 && t.a >= 22 })()', 20, 'past 37:21')
    f = files_since(n0)
    g20 = 'cdn.islamic.network/quran/audio/128/ar.alafasy/'
    check(any('037020' in u and '64kbps' in u for u in f) and any(u.startswith(g20) for u in f), '37:20 tried the 64 kbps folder, then the CDN')
    check(any('037022' in u for u in f), '37:21 failed everywhere and was skipped; 37:22 played')
    fail_rules.clear()

    print('5. random ayah preset')
    pg.locator('#presets .pre').nth(1).click()
    seen = set()
    for _ in range(6):
        pg.locator('#next').click(); pg.wait_for_timeout(250)
        c = cur(pg)
        if c: seen.add((c[0], c[1]))
    check(len(seen) >= 5, f'random ayahs differ ({len(seen)} different of 6)')
    check(pg.evaluate('window.__tl.S.mix.id') == 'rand-ayah', 'Random ayah mix playing')

    print('6. new mix in the editor: 112 + 113, vice versa, no loop → plays 113 then 112, then stops')
    pg.locator('.nav[data-v=vMix]').click()
    pg.locator('#newMix').click()
    pg.locator('#mxName').fill('Test mix')
    pg.select_option('#aS', '112'); pg.locator('#aGo').click()
    pg.select_option('#aS', '113'); pg.locator('#aGo').click()
    check(pg.locator('#mxItems .it').count() == 2, 'two items in the editor')
    pg.locator('#mxOrder .chip[data-o=rev]').click()
    check('Al-Falaq → Al-Ikhlas' in pg.locator('#mxOrderHint').inner_text(), 'order hint explains vice versa')
    pg.screenshot(path=str(SHOTS / '04-editor-phone.png'))
    n0 = len(asked)
    pg.locator('#mxPlay').click()
    wait_for(pg, "window.__tl.S.status === 'Finished'", 25, 'mix to finish')
    f = [re.search(r'/(\d{6})\.mp3', u).group(1) for u in files_since(n0) if 'everyayah' in u]
    played = []
    for x in f:
        if not played or played[-1] != x:
            played.append(x)
    check(played[:7] == ['001001', '113001', '113002', '113003', '113004', '113005', '001001'], f'113 first (vice versa): {played[:7]}')
    check(played[7:11] == ['112001', '112002', '112003', '112004'], 'then 112')
    check(pg.evaluate('window.__tl.S.status') == 'Finished', 'stops at the end (no loop)')
    check(any(m['name'] == 'Test mix' for m in pg.evaluate('window.__tl.mixes')), 'mix saved')
    check(pg.locator('#presets .pre').nth(7).inner_text().find('P8') >= 0, 'presets still 8')

    print('7. surahs view: search and play')
    pg.locator('.nav[data-v=vSurah]').click()
    pg.locator('#sq').fill('kahf')
    check(pg.locator('#sList .row').count() == 1, 'search "kahf" finds one surah')
    pg.locator('#sq').fill('saffat')
    check(pg.locator('#sList .row').count() == 1 and '37' in pg.locator('#sList .badge').first.inner_text(), 'search "saffat" finds 37')
    pg.locator('#sq').fill('18')
    pg.locator('#sList .hit').first.click()
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 18 })()', 10, 'Al-Kahf')
    check(cur(pg)[0] == 18, 'tapping a surah plays it')
    check(pg.locator('#dock').is_visible(), 'mini player shows outside the player')
    pg.locator('#sq').fill('')
    pg.locator('#sChips .chip[data-f=juz]').click()
    check(pg.locator('#sList .row').count() == 30, 'By juz lists 30')
    pg.screenshot(path=str(SHOTS / '05-surahs-phone.png'))
    pg.locator('#sChips .chip[data-f=all]').click()

    print('8. add a surah to a mix from the list')
    pg.locator('#sq').fill('Qaf')
    check(pg.locator('#sList .badge').first.inner_text() == '50', 'search "Qaf" puts Qaf (50) before Al-Ahqaf')
    pg.locator('#sList .ib').first.click()
    pg.locator('#addList .hit').nth(1).click()
    check(pg.evaluate('window.__tl.mixes[0].items.length') == 3 and pg.evaluate('window.__tl.mixes[0].items[2].s') == 50, 'Qaf added to P1')
    pg.evaluate("(() => { window.__tl.mixes[0].items.pop(); localStorage.setItem('tl.mixes', JSON.stringify(window.__tl.mixes)); })()")

    print('9. read view: follow along, tap to play from an ayah')
    pg.locator('.nav[data-v=vRead]').click()
    pg.wait_for_selector('#rBody .ay')
    check(pg.locator('#rSel').input_value() == '18', 'opens on the surah that is playing')
    check(pg.locator('#rBody .ay').count() == 110, 'Al-Kahf: 110 ayahs')
    pg.locator('#rBody .ay[data-a="10"]').click()
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 18 && t.a >= 10 })()', 10, '18:10')
    check(cur(pg)[1] >= 10, 'tap ayah 10 plays from 18:10')
    check(pg.locator('#rBody .ay.on').count() == 1, 'the playing ayah is highlighted')
    pg.screenshot(path=str(SHOTS / '06-read-phone.png'))
    pg.locator('#fsUp').click()
    check(pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--fs').trim()") == '30px', 'A+ makes the Arabic bigger')
    pg.locator('#fsDown').click()

    print('10. reciter sheet; reload resumes where it stopped')
    pg.locator('.nav[data-v=vPlay]').click()
    pg.locator('#kRec').click()
    pg.locator('#recList input[value=minshawi]').check()
    pg.locator('#shRec .js-close').click()
    check(pg.evaluate('window.__tl.set.rec') == 'minshawi', 'reciter saved')
    pg.locator('#presets .pre').nth(6).click()   # Al-Mulk · As-Sajdah
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s === 67 && t.a >= 2 })()', 10, '67:2')
    check(cur(pg)[2] == 'minshawi', 'new mix uses the chosen reciter')
    check(any('Minshawy_Murattal_128kbps/067' in u for u in asked), 'Minshawi folder requested')
    pg.locator('#play').click()
    stopped = cur(pg)
    pg.reload(); pg.wait_for_function('window.__tl'); pg.wait_for_timeout(500)
    check('carry on' in pg.locator('#lName').inner_text().lower(), 'after reload the LCD offers to carry on')
    pg.locator('#play').click()
    wait_for(pg, '!!window.__tl.S.cur', 5)
    resumed = cur(pg)
    check(resumed[:2] == stopped[:2], f'play resumes at the same ayah ({stopped} → {resumed})')

    print('11. backup, random sheet, info')
    pg.locator('#kInfo').click()
    bk = pg.locator('#bkText').input_value()
    check(json.loads(bk)[0]['id'] == 'saffat-qaf', 'backup code holds the mixes')
    pg.locator('#bkText').fill(json.dumps([{'name': 'Pasted', 'items': [{'k': 's', 's': 1}]}]))
    pg.locator('#bkLoad').click()
    check(pg.evaluate('window.__tl.mixes.some(m => m.name === "Pasted")'), 'pasted mixes load')
    pg.locator('#shInfo .js-close').click()
    pg.locator('#kRand').click()
    pg.locator('#rkChips .chip[data-k=rp]').click()
    pg.locator('#rnChips .chip[data-n="3"]').click()
    pg.locator('#rsChips .chip[data-sc="j:30"]').click()
    check('3 ayahs' in pg.locator('#rDesc').inner_text() and 'Juz Amma' in pg.locator('#rDesc').inner_text(), 'random sheet describes the pick')
    pg.screenshot(path=str(SHOTS / '07-random-phone.png'))
    pg.locator('#rGo').click()
    wait_for(pg, '(() => { const t = window.__tl.S.cur; return t && t.s >= 78 })()', 10)
    check(cur(pg)[0] >= 78, 'random passage from Juz Amma plays')
    pg.locator('#play').click()

    print('12. layout: nothing wider than the screen, no errors')
    for v in ('vPlay', 'vSurah', 'vMix', 'vRead'):
        pg.locator(f'.nav[data-v={v}]').click(); pg.wait_for_timeout(200)
        w = pg.evaluate(f"(() => {{ const v = document.getElementById('{v}'); return [v.scrollWidth, v.clientWidth]; }})()")
        check(w[0] <= w[1] + 1, f'{v}: no sideways scroll ({w[0]} ≤ {w[1]})')
    pg.locator('.nav[data-v=vPlay]').click()
    errs = [c for c in console if c[0] in ('error', 'pageerror') and not re.match(r'https://(everyayah\.com|cdn\.islamic\.network)/', c[2])]   # the 404s of step 4 are on purpose
    check(not errs, 'no console errors' + (': ' + str(errs[:3]) if errs else ''))

    small = br.new_context(viewport={'width': 360, 'height': 740}, device_scale_factor=2)
    small.route(re.compile(r'https://(everyayah\.com|cdn\.islamic\.network)/.*'), audio_route)
    sp = small.new_page(); sp.goto(BASE + '/?test=1'); sp.wait_for_function('window.__tl'); sp.wait_for_timeout(400)
    sp.locator('#presets .pre').first.click(); sp.wait_for_timeout(1500)
    w = sp.evaluate("(() => { const v = document.getElementById('vPlay'); return [v.scrollWidth, v.clientWidth]; })()")
    check(w[0] <= w[1] + 1, f'360 px phone: no sideways scroll ({w})')
    sp.screenshot(path=str(SHOTS / '08-playing-360.png'), full_page=False)
    desk = br.new_context(viewport={'width': 1280, 'height': 860})
    desk.route(re.compile(r'https://(everyayah\.com|cdn\.islamic\.network)/.*'), audio_route)
    dp = desk.new_page(); dp.goto(BASE + '/?test=1'); dp.wait_for_function('window.__tl'); dp.wait_for_timeout(400)
    dp.locator('#presets .pre').first.click(); dp.wait_for_timeout(1500)
    check(dp.locator('#mushaf2 .ar').is_visible(), 'desktop: big mushaf window beside the player')
    dp.screenshot(path=str(SHOTS / '09-desktop.png'))
    dp.keyboard.press('Space'); dp.wait_for_timeout(200)
    check(dp.evaluate('window.__tl.S.want') is False, 'desktop: Space pauses')

    for c in (small, desk, ctx):   # stop the other players so only this test's requests are recorded
        c.close()
    print('13. ruqyah mixes: there for new users, added once for existing users, and play in order')
    fresh = br.new_context(viewport={'width': 390, 'height': 844})
    fresh.route(re.compile(r'https://(everyayah\.com|cdn\.islamic\.network)/.*'), audio_route)
    fp = fresh.new_page(); fp.goto(BASE + '/?test=1'); fp.wait_for_function('window.__tl')
    ids = fp.evaluate('window.__tl.mixes.map(m => m.id)')
    check(ids[:8] == ['saffat-qaf', 'rand-ayah', 'rand-passage', 'rand-surah', 'amma', 'kursi', 'mulk-sajdah', 'yasin-rahman'] and 'ruqyah-short' in ids and 'ruqyah' in ids, 'new user: presets unchanged, both ruqyah mixes in Mixes')
    old = [{'id': 'saffat-qaf', 'name': 'As-Saffat ⇄ Qaf', 'items': [{'k': 's', 's': 37}, {'k': 's', 's': 50}], 'order': 'both', 'loop': True},
           {'id': 'mine', 'name': 'Saffat · Qaf · Mulk', 'items': [{'k': 's', 's': 37}, {'k': 's', 's': 50}, {'k': 's', 's': 67}]}]
    fp.evaluate(f"localStorage.clear(); localStorage.setItem('tl.mixes', JSON.stringify({json.dumps(old)}))")
    fp.reload(); fp.wait_for_function('window.__tl')
    ids = fp.evaluate('window.__tl.mixes.map(m => m.id)')
    check(ids == ['saffat-qaf', 'mine', 'ruqyah-short', 'ruqyah'], f'existing user: own mixes kept, ruqyah mixes added at the end ({ids})')
    fp.reload(); fp.wait_for_function('window.__tl')
    check(fp.evaluate('window.__tl.mixes.length') == 4, 'added only once')
    fp.evaluate("(() => { const m = window.__tl.mixes; m.splice(m.findIndex(x => x.id === 'ruqyah'), 1); localStorage.setItem('tl.mixes', JSON.stringify(m)); })()")
    fp.reload(); fp.wait_for_function('window.__tl')
    check(not fp.evaluate("window.__tl.mixes.some(m => m.id === 'ruqyah')"), 'a deleted ruqyah mix stays deleted')
    fp.evaluate("localStorage.clear()"); fp.reload(); fp.wait_for_function('window.__tl')
    n0 = len(asked)
    fp.evaluate("(() => { const i = window.__tl.mixes.findIndex(m => m.id === 'ruqyah-short'); window.__tl.mixes.unshift(window.__tl.mixes.splice(i, 1)[0]); })()")
    fp.locator('.nav[data-v=vMix]').click()
    fp.locator('#mList .hit').first.click()
    wait_for(fp, '(() => { const t = window.__tl.S.cur; return t && t.s === 112 })()', 30, 'reach Al-Ikhlas')
    f = []
    for u in files_since(n0):
        m = re.search(r'Alafasy_128kbps/(\d{6})\.mp3', u)
        if m and (not f or f[-1] != m.group(1)): f.append(m.group(1))
    want = ['001001', '001002', '001003', '001004', '001005', '001006', '001007', '002255', '002285', '002286', '001001', '112001']
    check(f[:12] == want, f'Ruqyah (short) plays Al-Fatiha, 2:255, 2:285–286, then the basmala and Al-Ikhlas ({f[:12]})')
    check(fp.evaluate('window.__tl.S.eng.mix.loop') is True, 'ruqyah mix loops')
    full = fp.evaluate("window.__tl.mixes.find(m => m.id === 'ruqyah').items.length")
    check(full == 21, f'Ruqyah (ilaj) has 21 parts ({full})')
    br.close()

print(f'\n{passed} passed, {len(problems)} failed')
for x in problems:
    print('  -', x)
sys.exit(1 if problems else 0)
