"""First screen and words: says what the app is, nothing leads outside, old addresses come back here (SPEC C1-C5).

Usage: python3 tests/front_test.py BASE_URL [--shots DIR] [--engines chromium,webkit] [--only walk,end,lines,small]
Also runs against the real site: nothing here needs localhost.
"""
import asyncio, os, re, sys
from playwright.async_api import async_playwright
arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
BASE = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'http://localhost:8817/'
SHOTS, ENGINES = arg('--shots', 'tests/shots'), arg('--engines', 'chromium,webkit').split(',')
ONLY = arg('--only', 'walk,end,lines,small').split(',')
SIZES = [(390, 844), (320, 640), (320, 540), (520, 736)]
TITLE = 'Duesoon: one-line contests with Pi prizes'
OLD = re.compile(r'deadline|reminder|hackathon|saved contest|elsewhere|add a link', re.I)
GONE = ['elsewhere', 'saved', 'post', 'reviews', 'c/sample-hack-day', 'c/nope', 'review/sample-hack-day']
OVER = """[...document.querySelectorAll('#app *,.sheet *')].filter(e => e.offsetParent && (e.getBoundingClientRect().right > innerWidth + 1
  || (e.matches('.po,.intro,.intro *,.hfoot') && getComputedStyle(e).display != 'inline' && e.scrollWidth > e.clientWidth + 1)
  || (e.matches('.po:not(.deck .po)') && e.scrollHeight > e.clientHeight + 1))).map(e => e.className + ':' + e.innerText.slice(0, 30))"""
fails, n = [], 0


def ck(ok, what):
    global n
    n += 1
    if not ok: fails.append(what); print('  FAIL', what)


async def walk(b, eng, w, h, theme):
    tag = f'{eng} {w}x{h} {theme}'
    c = await b.new_context(viewport={'width': w, 'height': h}, has_touch=True, color_scheme=theme, locale='en-US'); p = await c.new_page(); p.set_default_timeout(15000)
    errs, asked = [], []
    p.on('pageerror', lambda e: errs.append(str(e))); p.on('request', lambda r: asked.append(r.url))
    async def look(name):
        await p.wait_for_timeout(450)
        if SHOTS: await p.screenshot(path=f'{SHOTS}/front-{name}-{eng}-{w}x{h}-{theme}.png')
        t = await p.inner_text('body')
        ck(not OLD.search(t), f'{tag} {name}: old words {OLD.findall(t)}'); ck(await p.title() == TITLE, f'{tag} {name}: title')
        out = await p.evaluate("[...document.querySelectorAll('a[href]')].filter(a => a.origin !== location.origin).length + document.querySelectorAll('[data-act=open]').length"); ck(out == 0, f'{tag} {name}: {out} ways outside')
        over = await p.evaluate(OVER); ck(not over, f'{tag} {name}: too wide or tall {over}')
        return t
    async def at(q, hsh=''):
        await p.goto('about:blank'); await p.goto(f'{BASE}{q}{hsh}'); await p.wait_for_selector('.po:not(.wait),.about,.ctr,h1')
    for name, q in (('real', '?'), ('none', '?demo=1&rounds=none')):
        await at(q); t = await look(name)
        if name == 'none' or 'No contests open' in t:
            ck(all(x in t for x in ('No contests open', 'How it works', 'One line can win a prize in Pi', 'only after the winner says it came', 'Open the first one for 1 Pi')) and 'Open one' not in t, f'{tag} {name}: says what it is')
            how = await p.locator('.how').bounding_box(); ck(how['height'] >= 44, f'{tag} how it works {how}')
    for name, q in (('one', '?demo=1&rounds=one'), ('many', '?demo=1')):
        await at(q); await look(name)
        ck(await p.locator('.intro').is_visible() == (h >= 580), f'{tag} {name}: the line above the poster')
        m = await p.locator('.hfoot a').first.bounding_box(); ck(abs(m['x'] - (14 if w < 360 else 20)) < 1.5, f'{tag} {name}: Mine at the left {m}')
        o = p.locator('.hfoot .ac'); ck(await o.count() == (name == 'many'), f'{tag} {name}: Open one')
        if name == 'many': r = await o.bounding_box(); ck(abs(w - r['x'] - r['width'] - (14 if w < 360 else 20)) < 1.5, f'{tag} Open one at the right {r}')
    await p.click('.top [data-act=signin]'); await p.wait_for_selector('.sheet.open'); ck('or say your prize came' in await look('signin'), f'{tag} sign-in words'); await p.click('[data-act=close-sheet]'); await p.wait_for_timeout(400)
    await at('?demo=1', '#/about'); await look('about')
    for f in ('privacy.html', 'terms.html'):
        await p.goto(BASE + f); t = await p.inner_text('body'); ck(not OLD.search(t), f'{tag} {f}: {OLD.findall(t)}')
    for g in GONE:
        for q in ('?demo=1', '?demo=1&elsewhere=0'):
            await at(q, '#/about'); await p.evaluate(f"location.hash = '#/{g}'"); await p.wait_for_selector('.po:not(.wait)'); ck(await p.evaluate('location.hash') in ('', '#/'), f'{tag} {g} comes back here')
            ck(not await p.locator('#toast.show').count(), f'{tag} {g}: no message'); await p.go_back(); await p.wait_for_selector('.about'); ck(await p.evaluate('location.hash') == '#/about', f'{tag} {g}: Back')
        await at('?demo=1', f'#/{g}'); await p.wait_for_selector('.po:not(.wait)'); ck(await p.evaluate('location.hash') == '#/', f'{tag} {g} typed')
    # send a line, see where the result will be
    await at('?demo=1', '#/write/r-sample-late'); await p.fill('#line', 'My alarm clock is on strike'); await p.click('#ln-go'); await p.click('[data-act=do-signin]')
    await p.wait_for_selector('#toast.show >> text=The result will be in Mine.'); await look('sent'); ck(not await p.locator('.intro').count(), f'{tag} no line when signed in')
    await p.wait_for_timeout(4300); ck(await p.locator('#toast.show').count() == 1, f'{tag} still there after 4.7 s'); await p.click('#toast button'); await p.wait_for_timeout(500); ck(await p.evaluate('location.hash') == '#/mine', f'{tag} Mine button')
    ck(not any(u.split('?')[0].endswith('/data.js') for u in asked), f'{tag} list file not read'); ck(not errs, f'{tag} errors {errs}')
    await c.close()


async def end(b, eng, w, h):
    """Send a line, win, say the prize came, then the reviews; both review pages carry the demo line."""
    tag = f'{eng} {w} end'; c = await b.new_context(viewport={'width': w, 'height': h}, has_touch=True, locale='en-US'); p = await c.new_page(); p.set_default_timeout(20000)
    await p.goto(f'{BASE}?demo=1#/write/r-sample-cart'); await p.fill('#line', 'Pedal & Pour'); await p.click('#ln-go'); await p.click('[data-act=do-signin]'); await p.click('text=Skip to when yours closes')
    await p.click('text=Share my wallet address'); await p.click('text=/I got my 5/'); await p.click('text=Yes, I got it'); await p.wait_for_selector('text=5 Pi received'); ck(True, '')
    for name, hsh in (('reviews', '#/r/r-sample-cart/reviews'), ('review', '#/review/r-sample-cart')):
        await p.evaluate(f"location.hash = '{hsh}'"); await p.wait_for_timeout(1200); ck(await p.evaluate('location.hash') == hsh, f'{tag} {name} opens')
        ck('Demo wallet and sample contests. No real Pi.' == await p.locator('#app > .demo').first.inner_text(), f'{tag} {name} demo line')
        if SHOTS: await p.screenshot(path=f'{SHOTS}/front-{name}-{eng}-{w}.png')
    await p.click('[data-star="5"]'); await p.click('[data-seg=paid][data-v=yes]'); await p.click('[data-seg=replied][data-v=yes]'); await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Review posted'); ck(True, ''); await c.close()


async def lines(b, prompt, want):
    c = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, locale='en-US'); p = await c.new_page(); p.set_default_timeout(20000)
    await p.goto(f'{BASE}?demo=1#/new'); await p.fill('#np-prompt', prompt); await p.evaluate('document.activeElement.blur()'); await p.click('text=/Pay 1 Pi/ >> visible=true'); await p.click('.sheet [data-act=do-signin]')
    try: await p.click('text=/Pay 1 Pi/ >> visible=true', timeout=2500)
    except Exception: pass
    await p.click('text=Skip to when yours closes'); await p.wait_for_timeout(1500)
    got = await p.evaluate("Object.entries(JSON.parse(localStorage['duesoon-demo-store'])).filter(([k]) => /entry\\/made-up/.test(k) && !/r-sample/.test(k)).map(([, v]) => v.text)"); ck(len(got) == 4 and want in got, f'{prompt}: {got}'); await c.close()


# Lines of each paragraph as drawn, and what the message on screen lies over.
DRAWN = """s => [...document.querySelectorAll(s)].map(e => { const out = [], w = document.createTreeWalker(e, 4); let n, y = null; while (n = w.nextNode()) for (const m of n.data.matchAll(/[^ \\n]+/g)) {
  const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const t = r.getBoundingClientRect().top; if (y === null || Math.abs(t - y) > 4) { out.push([]); y = t; } out.at(-1).push(...m[0].split('\u00a0')); } return out; })"""
UNDER = """() => { const t = document.querySelector('#toast').getBoundingClientRect(); return [...document.querySelectorAll('.ft,.acts,.ask,.ask~.sm,.stp,.und,.top button')].filter(e => { const r = e.getBoundingClientRect(); return r.height && r.top < t.bottom && r.bottom > t.top && r.left < t.right && r.right > t.left; }).map(e => e.className + ':' + e.innerText.slice(0, 40)).concat(t.top < 0 || t.bottom > innerHeight ? ['off screen'] : []); }"""


async def small(b, eng, w, h):
    """C6: no lone last word on the empty first screen. C7: a message leaves the step and the advice under it readable."""
    tag = f'{eng} {w}x{h}'; c = await b.new_context(viewport={'width': w, 'height': h}, has_touch=True, locale='en-US'); p = await c.new_page(); p.set_default_timeout(20000)
    await p.goto(f'{BASE}?demo=1&rounds=none'); await p.wait_for_selector('.dash .sub'); await p.evaluate('document.fonts.ready')
    for ls in await p.evaluate(DRAWN, '.dash .sub'): ck(len(ls) == 1 or len(ls[-1]) > 1, f'{tag} lone last word {ls}')
    if SHOTS: await p.screenshot(path=f'{SHOTS}/small-empty-{eng}-{w}x{h}.png')
    async def clear(name, words):
        await p.wait_for_selector(f'#toast.show >> text={words}'); await p.wait_for_timeout(300); u = await p.evaluate(UNDER); ck(not u, f'{tag} {name}: message over {u}')
        if SHOTS: await p.screenshot(path=f'{SHOTS}/small-{name}-{eng}-{w}x{h}.png')
    await p.goto('about:blank'); await p.goto(f'{BASE}?demo=1#/write/r-sample-cart'); await p.fill('#line', 'Pedal & Pour'); await p.click('#ln-go'); await p.click('[data-act=do-signin]'); await p.click('text=Skip to when yours closes')
    await p.click('text=Share my wallet address'); await clear('shared', 'Shared with')
    await p.click('text=/I got my 5/'); await p.click('text=Yes, I got it'); await clear('received', 'Received.'); await c.close()


async def main():
    if SHOTS: os.makedirs(SHOTS, exist_ok=True)
    async with async_playwright() as pw:
        for eng in ENGINES:
            b = await getattr(pw, eng).launch()
            sets = dict(walk=[(walk, b, eng, w, h, t) for w, h in SIZES for t in ('dark', 'light')], end=[(end, b, eng, 390, 844), (end, b, eng, 320, 640)], small=[(small, b, eng, w, h) for w, h in SIZES + [(1280, 800)]], lines=[(lines, b, *x) for x in (('Name my noodle shop', 'Second Nature'), ('A slogan for our bakery', 'Better with company'), ('Best thing about winter', 'Worth every minute'))])
            jobs = [f(*a) for k in ONLY for f, *a in sets[k]]
            for i in range(0, len(jobs), 3):
                for r in await asyncio.gather(*jobs[i:i + 3], return_exceptions=True):
                    if r: ck(False, f'{eng} stopped: {str(r)[:300]}')
            await b.close()
    print(f'{n} checks, {len(fails)} failed'); sys.exit(bool(fails))
asyncio.run(main())
