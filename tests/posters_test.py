"""Poster screens: home, opening a contest, one contest, writing a line.

Usage: python3 tests/posters_test.py BASE_URL [--shots DIR] [--engines chromium,webkit] [--sizes 390x844,...] [--only looks,write,...] [--patience N] [--jobs N]
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
BASE = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'http://localhost:8817/'
SHOTS, ENGINES, ONLY = arg('--shots', 'tests/shots'), arg('--engines', 'chromium,webkit').split(','), arg('--only', '')
SIZES = [tuple(map(int, x.split('x'))) for x in arg('--sizes', '390x844,320x640,320x540,520x736').split(',')]
JOBS = int(arg('--jobs', '2'))
SLOW = float(arg('--patience', '1'))
fails, count = [], 0
LONG_Q = 'What should we call the little free library outside our school gate this winter?'
LONG = 'A small wooden house where every book you leave behind finds the next kid who needed exactly that story on exactly that rainy afternoon too.'
KO = '비 오는 날 정류장에서 버스를 기다리다가 누군가 두고 간 우산을 보고 오늘은 조금 천천히 가도 괜찮겠다고 생각한 사람들을 위해 우리가 매일 아침 조용히 불을 켜 두는 작고 따뜻한 가게 앞 의자에 앉아 잠깐 쉬어 가세요 그리고 내일 또 만나요'
WORD = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerk'


def ck(ok, what):
    global count
    count += 1
    if not ok:
        fails.append(what); print('  FAIL', what)


async def mk(b, q='', w=390, h=844, theme='dark', hash='', touch=True):
    c = await b.new_context(viewport={'width': w, 'height': h}, has_touch=touch, color_scheme=theme)
    p = await c.new_page(); p.errs = []; p.tag = f'{w}x{h} {theme}'
    p.set_default_timeout(7000 * SLOW)
    p.on('pageerror', lambda e: p.errs.append(str(e)))
    await p.goto(f'{BASE}?demo=1&theme={theme}{q}{hash}'); await p.wait_for_selector('.po:not(.wait)'); await p.wait_for_timeout(350)
    return c, p


async def done(c, p, what):
    ck(not p.errs, f'{what}: no page errors {p.errs[:2]}'); await c.close()

async def T(p, s='body'): return (await p.inner_text(s)).replace('\xa0', ' ')
H = lambda p: p.evaluate("location.hash || '#/'")
signin = lambda p: p.click('.sheet [data-act=do-signin]')

# Nothing leaves a poster, nothing is cut sideways, 16 or more between the big words and what follows, no small text, 44 high targets.
LOOK = """() => { const bad = [], n = e => (e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 20);
if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('sideways');
for (const po of document.querySelectorAll('.po:not(.px>.po:not([data-fit]))')) { const r = po.getBoundingClientRect(), pad = parseFloat(getComputedStyle(po).paddingBottom);
  if (!po.matches('.own') && po.lastElementChild && po.lastElementChild.getBoundingClientRect().bottom > r.bottom - pad + 1) bad.push('out of poster ' + n(po.lastElementChild));
  for (const e of po.querySelectorAll('.q:not(.ruler),.big,.sm span,.qh')) { if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).textOverflow !== 'ellipsis') bad.push('cut ' + n(e)); }
  const sp = po.querySelector('.sp'); if (sp && sp.offsetHeight < 15.5) bad.push('gap ' + sp.offsetHeight); }
for (const e of document.querySelectorAll('#app *, .sheet *')) { if (e.offsetParent && [...e.childNodes].some(x => x.nodeType === 3 && x.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12 && !e.closest('.dt')) bad.push('small ' + n(e)); }
for (const e of document.querySelectorAll('.pg button,.pg a')) { const r = e.getBoundingClientRect(); if (r.height && r.height < 43.5 && !e.matches('.pdt,.dl,.demo button')) bad.push('low ' + Math.round(r.height) + ' ' + n(e)); if (r.width && !e.closest('.px') && (r.left < -1 || r.right > innerWidth + 1)) bad.push('off ' + n(e)); }
const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
for (let t; (t = w.nextNode());) { if (!t.parentElement.offsetParent || t.parentElement.closest('.q,.won,.pgs')) continue;
  for (const m of t.data.matchAll(/[A-Z][a-z]{2}\\s\\d{1,2}\\b|[\\d,]*\\d\\sPi\\b/g)) { const g = document.createRange(); g.setStart(t, m.index); g.setEnd(t, m.index + m[0].length); if (new Set([...g.getClientRects()].map(r => Math.round(r.top / 8))).size > 1) bad.push('split ' + m[0]); } }
return bad }"""


# The poster waiting below: its words are whole lines inside the strip that shows, never cut by the edge.
PEEK = """() => { const k = document.getElementById('deck').getBoundingClientRect(), a = [...document.querySelectorAll('article')].find(e => e.getBoundingClientRect().top > k.top + 5);
if (!a) return null; const seen = [...a.querySelectorAll('h2,.pk,.pdt')].filter(e => +getComputedStyle(e).opacity > 0 && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().height && e.getBoundingClientRect().top < k.bottom);
return { strip: k.bottom - a.getBoundingClientRect().top, seen: seen.map(e => ({ size: parseFloat(getComputedStyle(e).fontSize), over: e.getBoundingClientRect().bottom - k.bottom, wide: e.scrollWidth - e.clientWidth, text: e.textContent })) } }"""


# Scrolled to the end: the last poster fills the list from edge to edge, big words only, nothing after it.
END = """() => { const k = document.getElementById('deck').getBoundingClientRect(), a = [...document.querySelectorAll('article')].at(-1), r = a.getBoundingClientRect();
return { own: document.querySelectorAll('.own').length, top: r.top - k.top, bottom: r.bottom - k.bottom, large: getComputedStyle(a.querySelector('.q')).opacity, small: getComputedStyle(a.querySelector('.pk')).opacity } }"""


async def look(p, name, eng):
    await p.wait_for_timeout(260)
    os.makedirs(SHOTS, exist_ok=True)
    await p.screenshot(path=f"{SHOTS}/{eng}-{p.tag.replace(' ', '-')}-{name}.png")
    bad = await p.evaluate(LOOK)
    ck(not bad, f'{eng} {p.tag} {name}: {bad[:4]}')


async def looks(b, eng, size):
    for w, h in [size]:
        for theme in ('dark', 'light'):
            c, p = await mk(b, '&rounds=one', w, h, theme); await look(p, '1-first-day', eng); ck(await p.locator('.own').count() == 1 and not await p.locator('text=Open one').count(), 'one contest: the dashed box stays'); await done(c, p, 'first day')
            c, p = await mk(b, '&rounds=none', w, h, theme); await look(p, '1-none', eng); ck('No contests open right now' in await T(p), 'empty words'); await done(c, p, 'none')
            c, p = await mk(b, '', w, h, theme); await look(p, '2-home', eng)
            for q in (None, LONG_Q, WORD, '우리 동네 버스 정류장에 붙일 한 줄을 지어 주세요'):
                if q: await p.evaluate("q => { for (const e of document.querySelectorAll('[data-round=r-sample-cart] h2,[data-round=r-sample-cart] .pk')) e.textContent = q; dispatchEvent(new Event('resize')) }", q); await p.wait_for_timeout(150)
                k = await p.evaluate(PEEK); ck(k and all(e['over'] <= 0 and e['wide'] <= 1 for e in k['seen']) and (k['strip'] < 70 or len(k['seen']) == 1), f'{eng} {p.tag}: next poster is not cut {k}')
                if not q and h == 844: ck(k['seen'][0]['size'] == 44, f'{eng} {p.tag}: 44 as in the mockup {k}')
            for i in (1, 2):
                await p.evaluate("i => { const d = document.getElementById('deck'); d.scrollTop = document.querySelectorAll('article')[i].offsetTop - d.offsetTop }", i); await p.wait_for_timeout(500)
                k = await p.evaluate(PEEK); ck(k and all(e['over'] <= 0 and e['wide'] <= 1 for e in k['seen']) and (k['strip'] < 70 or len(k['seen']) == 1), f'{eng} {p.tag}: poster {i + 2} waits uncut {k}')
            await p.evaluate("document.getElementById('deck').scrollTop = 99999"); await p.wait_for_timeout(500); await look(p, '2-home-end', eng)
            e = await p.evaluate(END); ck(not e['own'] and abs(e['top']) <= 1 and abs(e['bottom']) <= 1 and e['large'] == '1' and e['small'] == '0', f'{eng} {p.tag}: the last poster fills the list {e}')
            await p.goto(f'{BASE}?demo=1&theme={theme}#/r/r-sample-cart'); await p.wait_for_selector('.pdt'); await look(p, '3-one', eng)
            await p.click('[data-act=r-write]'); await look(p, '4-write-empty', eng)
            for name, text in (('short', 'Cart Blanche'), ('140', LONG), ('ko', KO[:140]), ('word', WORD)):
                await p.fill('#line', text); await look(p, f'4-write-{name}', eng)
            # with a phone keyboard: only the text box gives way
            await p.fill('#line', LONG); await p.set_viewport_size({'width': w, 'height': h - (210 if w < 360 else 262)}); await p.wait_for_timeout(200); await look(p, '4-write-keyboard', eng)
            size = await p.evaluate("parseFloat(getComputedStyle(document.getElementById('line')).fontSize)"); ck(size >= 28, f'{p.tag}: never under 28 ({size})')
            await p.set_viewport_size({'width': w, 'height': h})
            await p.goto(f'{BASE}?demo=1&theme={theme}#/new'); await p.wait_for_selector('#np-prompt'); await look(p, '5-new-empty', eng)
            await p.set_viewport_size({'width': w, 'height': h - (210 if w < 360 else 300)}); await p.fill('#np-prompt', 'Caption this: a cat in a meeting'); await p.wait_for_timeout(250)
            r = await p.evaluate("(() => { const b = document.getElementById('np-pay'), r = b.getBoundingClientRect(), q = document.getElementById('np-prompt').getBoundingClientRect(); return [innerHeight - r.bottom, document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b, q.top, r.top] })()")
            ck(r[0] >= 0 and r[1] and 0 <= r[2] < r[3] - 28, f'{eng} {p.tag}: pay button above the keyboard {r}'); await look(p, '5-new-keyboard', eng); await p.set_viewport_size({'width': w, 'height': h})
            for name, text in (('cat', 'Caption this: a cat in a meeting'), ('80', LONG_Q), ('ko', '우리 동네 버스 정류장에 붙일 한 줄을 지어 주세요')):
                await p.fill('#np-prompt', text); await look(p, f'5-new-{name}', eng)
            await p.click('[data-act=n-details]'); await p.fill('#np-details', (LONG + ' ') * 3); await look(p, '6-details', eng)
            ck(await T(p, '#np-dn') == '300/300', 'details stop at 300'); await done(c, p, f'looks {p.tag}')


async def home(b, eng):
    c, p = await mk(b)
    order = await p.evaluate("[...document.querySelectorAll('article')].map(e => e.dataset.round)")
    ck(order == ['r-sample-late', 'r-sample-cart', 'r-sample-club', 'r-sample-first'], f'soonest first {order}')
    d = await p.evaluate("(() => { const a = document.querySelectorAll('article'), k = document.getElementById('deck').getBoundingClientRect(); return [a[1].getBoundingClientRect().top, k.bottom] })()")
    ck(80 <= d[1] - d[0] <= 160, f'next poster peeks {d}')
    await p.click('text=Contests elsewhere'); await p.wait_for_selector('.chips'); ck(await H(p) == '#/elsewhere', 'elsewhere'); await p.go_back(); await p.wait_for_selector('#deck')
    # what is scrolled to stays after a visit elsewhere
    await p.evaluate("document.getElementById('deck').scrollTop = document.querySelectorAll('article')[2].offsetTop - document.getElementById('deck').offsetTop"); await p.wait_for_timeout(500)
    top = "[...document.querySelectorAll('article')].find(e => e.getBoundingClientRect().top >= 0).dataset.round"
    ck(await p.evaluate(top) == 'r-sample-club', 'snapped to the third'); ck(await p.evaluate("(() => { const a = document.querySelector('[data-round=r-sample-club]'); return getComputedStyle(a.querySelector('h2')).opacity + getComputedStyle(a.querySelector('.pk')).opacity })()") == '10', 'arrived: the big words only'); await p.click('[data-round=r-sample-club] [data-act=r-write]'); ck(await H(p) == '#/write/r-sample-club', 'write opens'); await p.click('[data-act=back]'); await p.wait_for_selector('#deck'); await p.wait_for_timeout(200)
    ck(await p.evaluate(top) == 'r-sample-club', 'back at the same poster'); await done(c, p, 'home')
    # signed out, offline: old list with a line, and nothing at all
    c, p = await mk(b); await p.goto(f'{BASE}?demo=1&offline=1'); await p.wait_for_selector('text=Offline. Showing contests from'); ck(await p.locator('article').count() == 4, 'offline keeps the posters'); await look(p, '7-offline', eng); await done(c, p, 'offline')
    c, p = await mk(b, '&offline=1'); ck('Couldn’t load contests' in await T(p) and await p.locator('[data-act=r-retry]').count() == 1, 'nothing kept'); await done(c, p, 'offline empty')
    c, p = await mk(b, hash='#/r/r-nope'); ck('isn’t listed anymore' in await T(p), 'unknown contest'); await done(c, p, 'unknown')
    c, p = await mk(b, '&rounds=one', hash='#/new'); ck(await p.locator('[data-color][aria-checked=true]').count() == 1, 'one color chosen'); await done(c, p, 'new direct')


async def writes(b, eng):
    c, p = await mk(b)
    ms = await p.evaluate("(() => { const t = performance.now(); document.querySelector('[data-round=r-sample-cart] [data-act=r-write]').click(); return [performance.now() - t, document.activeElement.id] })()")
    ck(ms[0] < 100 and ms[1] == 'line', f'opens within 100 ms with the cursor in it {ms}')
    ck(await p.get_attribute('#ln-go', 'aria-disabled') == 'true', 'empty: dimmed'); await p.click('#ln-go', force=True); ck(await p.locator('.sheet').count() == 0, 'empty: nothing happens')
    await p.fill('#line', 'Cart Blanche'); ck('12/140' in await T(p), 'count')
    # details: the cursor comes back
    await p.click('.wd'); await p.wait_for_selector('.sheet.open .scrolls'); await p.wait_for_timeout(300); await look(p, '8-details-sheet', eng); await p.click('.sheet [data-act=close-sheet]'); await p.wait_for_timeout(350)
    ck(await p.evaluate("document.activeElement.id") == 'line' and await p.input_value('#line') == 'Cart Blanche', 'details closed: cursor and words are back')
    await p.reload(); await p.wait_for_selector('#line'); ck(await p.input_value('#line') == 'Cart Blanche', 'typed words survive a reload')
    await p.click('#ln-go'); await p.wait_for_selector('.sheet.open'); ck('Sign in to submit your line' in await T(p, '.sheet'), 'asks to sign in only now'); await signin(p)
    await p.wait_for_selector('#toast.show >> text=Submitted. Sealed until'); await p.wait_for_timeout(300)
    ck(await H(p) == '#/', f'back where it started {await H(p)}'); ck(await T(p, '[data-round=r-sample-cart] .btn') == 'Edit yours', 'poster says Edit yours'); ck('7 entries' in await T(p, '[data-round=r-sample-cart]'), 'counted')
    await look(p, '9-submitted', eng)
    await p.reload(); await p.wait_for_selector('.av'); await p.wait_for_timeout(700)
    await p.goto(f'{BASE}?demo=1&theme=dark'); await p.wait_for_selector('.av'); await p.wait_for_timeout(700)
    ck(await p.locator('article .btn', has_text='Edit yours').count() == 1, 'still mine after reload')
    await p.click('text=Edit yours'); ck(await p.input_value('#line') == 'Cart Blanche', 'my line is filled in'); ck(await p.get_attribute('#ln-go', 'aria-disabled') == 'true' and await T(p, '#ln-go') == 'Save changes', 'nothing changed: dimmed')
    await p.fill('#line', 'Cart  Noir\nplease'); ck(await p.input_value('#line') == 'Cart  Noir please', 'break became a space'); await p.click('#ln-go'); await p.wait_for_selector('#toast.show >> text=Submitted'); await p.wait_for_selector('#deck')
    ck((await p.evaluate("window.__duesoon.S.rd.items.find(r => r.id === 'r-sample-cart').mine.text")) == 'Cart Noir please', 'saved change'); ck('7 entries' in await T(p, '[data-round=r-sample-cart]'), 'an edit is not a second entry')
    await done(c, p, 'write')

    # not sent, then sent; two quick taps send once
    c, p = await mk(b, hash='#/write/r-sample-club'); await p.evaluate('window.__failEntry = 1'); await p.fill('#line', 'Keep going'); await p.click('#ln-go'); await signin(p); await p.wait_for_selector('text=Not sent. Your line is still here.')
    ck(await p.input_value('#line') == 'Keep going' and await T(p, '#ln-go') == 'Try again', 'line kept'); await look(p, '10-not-sent', eng)
    await p.evaluate("() => { window.__failEntry = 0; const b = document.getElementById('ln-go'); b.click(); window.__t = b.textContent; b.click(); }"); ck(await p.evaluate('window.__t') == 'Submitting', 'says Submitting at once')
    await p.wait_for_selector('#toast.show >> text=Submitted'); await p.wait_for_selector('#deck'); await done(c, p, 'retry')

    # closes while writing: words stay and can be copied
    c, p = await mk(b, hash='#/write/r-sample-club'); await p.fill('#line', 'Too late'); await p.click('#ln-go'); await signin(p); await p.wait_for_selector('#deck,#toast.show')
    await p.goto(f'{BASE}?demo=1#/write/r-sample-cart'); await p.reload(); await p.wait_for_selector('#line'); await p.wait_for_timeout(1200); await p.fill('#line', 'Too late')
    await p.evaluate("(() => { const real = Date.now; Date.now = () => real() + 9 * 864e5 })()"); await p.click('#ln-go'); await p.wait_for_selector('text=This contest just closed.'); ck(await p.input_value('#line') == 'Too late' and await T(p, '#ln-go') == 'Copy my line', 'closed: words stay'); await look(p, '11-closed', eng); await done(c, p, 'closed')

    # wrote one before, typed another signed out: never replaced without saying so
    c, p = await mk(b, hash='#/write/r-sample-cart'); await p.fill('#line', 'First'); await p.click('#ln-go'); await signin(p); await p.wait_for_selector('#toast.show >> text=Submitted'); await p.wait_for_timeout(300)
    await p.evaluate("localStorage.removeItem('duesoon-signed'); localStorage.removeItem('duesoon-rounds')"); await p.goto(f'{BASE}?demo=1#/write/r-sample-cart'); await p.reload(); await p.wait_for_selector('#line'); await p.fill('#line', 'Second'); await p.click('#ln-go'); await signin(p)
    await p.wait_for_selector('text=You already wrote one. This replaces it.'); ck(await T(p, '#ln-go') == 'Replace my entry', 'asks first'); await p.click('#ln-go'); await p.wait_for_selector('#toast.show >> text=Submitted'); await done(c, p, 'replace')
    c, p = await mk(b, '&outside=1', hash='#/write/r-sample-cart'); await p.fill('#line', 'Outside'); await p.click('#ln-go'); await signin(p); await p.wait_for_selector('text=Sign in works in Pi Browser'); ck(await p.input_value('#line') == 'Outside', 'outside Pi: line kept'); await done(c, p, 'outside')


async def opens(b, eng):
    c, p = await mk(b); await p.click('.hfoot >> text=Open one'); await p.wait_for_selector('#np-prompt')
    ck(await T(p, '#np-pay') == 'Write a prompt first' and await p.get_attribute('#np-pay', 'aria-disabled') == 'true', 'empty: says what to do'); await p.click('#np-pay', force=True); ck(await p.evaluate('document.activeElement.id') == 'np-prompt' and not await p.locator('.sheet').count(), 'goes to the prompt')
    await p.fill('#np-prompt', 'x' * 90); ck(len(await p.input_value('#np-prompt')) == 80, 'stops at 80')
    await p.fill('#np-prompt', 'Name our reading group'); await p.click('[data-step="1"]'); await p.click('[data-step="1"]'); ck(await T(p, '#np-prize') == '3 Pi prize', f'steps by one {await T(p, "#np-prize")}')
    bx = await p.locator('[data-step="1"]').bounding_box(); await p.mouse.move(bx['x'] + 20, bx['y'] + 20); await p.mouse.down(); await p.wait_for_timeout(1500); await p.mouse.up(); held = await p.evaluate('window.__duesoon.S.rd.draft.prize'); await p.wait_for_timeout(300)
    ck(held > 8 and await p.evaluate('window.__duesoon.S.rd.draft.prize') == held, f'holding goes on and stops with the finger ({held})')
    for _ in range(3): await p.click('[data-step="-1"]')
    await p.evaluate("window.__duesoon.S.rd.draft.prize = 1"); await p.click('[data-step="-1"]'); ck(await T(p, '#np-prize') == 'For fun, no prize', 'zero is for fun'); await p.click('[data-step="-1"]', force=True); ck(await T(p, '#np-prize') == 'For fun, no prize', 'not under zero'); await p.click('[data-step="1"]')
    await p.click('[data-color="#FFABC9"]'); ck(await p.evaluate("getComputedStyle(document.getElementById('np')).backgroundColor") == 'rgb(255, 171, 201)', 'color shows at once')
    # time
    await p.click('[data-act=n-when]'); await p.wait_for_selector('.sheet.open #when'); await p.wait_for_timeout(300); await look(p, '12-when', eng); await p.fill('#when', '2025-01-01T10:00'); await p.click('text=Done'); ck('Pick a time from 1 hour' in await T(p, '.sheet'), 'past time refused')
    await p.evaluate("(() => { const d = new Date(Date.now() + 3 * 864e5); d.setHours(18, 30); document.getElementById('when').value = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16) })()"); await p.click('text=Done'); await p.wait_for_timeout(350); ck('18:30' in await T(p, '#np-when') and not await p.locator('.sheet').count(), 'time changed')
    # details, back with the phone's Back too
    await p.click('[data-act=n-details]'); ck(await p.evaluate('document.activeElement.id') == 'np-details', 'cursor in details'); await p.fill('#np-details', 'We meet on Tuesdays.'); await p.click('text=Done'); await p.wait_for_selector('#np-prompt'); ck('Edit details' in await T(p), 'details kept')
    await p.reload(); await p.wait_for_selector('#np-prompt'); ck(await p.input_value('#np-prompt') == 'Name our reading group' and '1 Pi prize' in await T(p), 'draft survives a reload')
    await p.click('#np-pay'); await p.wait_for_selector('.sheet.open'); ck('Sign in to open a contest' in await T(p, '.sheet'), 'sign in at the button'); await signin(p)
    await p.wait_for_selector('#np-pay .spin'); ck('Confirming your payment' in await T(p) and await p.locator('#np-prompt:disabled').count() == 1, 'confirming, nothing can change'); await look(p, '13-confirming', eng)
    await p.wait_for_selector('#toast.show >> text=Your contest is open.'); await p.wait_for_selector('#deck'); await p.wait_for_timeout(300)
    first = p.locator('article').first; t = await first.inner_text(); ck('Name our reading group' in t and 'You’re the host' in t and 'No entries yet' in t and 'Share it' in t and await H(p) == '#/', f'mine on top {t!r}'); await look(p, '14-open', eng)
    ck(await p.locator('article').count() == 5, 'one contest, not two')
    await p.click('.hfoot >> text=Open one'); await p.wait_for_selector('#np-prompt'); ck(await p.input_value('#np-prompt') == '', 'next draft starts clean'); await p.go_back(); await p.wait_for_selector('#deck')
    rid = await first.get_attribute('data-round')
    await p.goto(f'{BASE}?demo=1&user=sample_guest#/r/{rid}'); await p.evaluate("localStorage.removeItem('duesoon-signed'); localStorage.removeItem('duesoon-rounds')"); await p.reload(); await p.wait_for_selector('article'); ck('by kim_tae' in await T(p) and await T(p, 'article .btn') == 'Write yours', 'someone else can write'); await p.click('[data-act=r-write]'); await p.fill('#line', 'Page Turners'); await p.click('#ln-go'); await signin(p); await p.wait_for_selector('#toast.show >> text=Submitted'); await p.wait_for_selector('article'); ck(await H(p) == f'#/r/{rid}' and 'Edit yours' in await T(p) and '1 entry' in await T(p), 'opened and entered, end to end'); await done(c, p, 'open')

    for how, words in (('cancel', 'Payment cancelled'), ('fail', 'Payment didn’t go through')):
        c, p = await mk(b, f'&pay={how}', hash='#/new'); await p.fill('#np-prompt', 'Keep me'); await p.click('#np-pay'); await signin(p); await p.wait_for_selector(f'text={words}'); ck(await p.input_value('#np-prompt') == 'Keep me' and await T(p, '#np-pay') == 'Try again for 1 Pi' and 'Nothing was charged' in await T(p), f'{how}: everything kept'); await look(p, f'15-{how}', eng); await done(c, p, how)
    # paid, but the server cannot save it yet: no second payment, and it lands later
    c, p = await mk(b, hash='#/new'); await p.fill('#np-prompt', 'Paid early'); await p.evaluate("(() => { const a = window.__duesoon.api, real = a.complete; let n = 0; a.complete = (...x) => n++ < 1 ? Promise.reject(new Error('down')) : real(...x) })()"); await p.click('#np-pay'); await signin(p)
    await p.wait_for_selector('text=We got your payment'); ck(await p.locator('#np-pay').count() == 0, 'no pay button after paying'); await look(p, '16-paid', eng); await p.wait_for_selector('#toast.show >> text=Your contest is open.', timeout=9000 * SLOW); await done(c, p, 'paid late')
    c, p = await mk(b, hash='#/new'); await p.fill('#np-prompt', 'Paid then closed'); await p.evaluate("(() => { window.__duesoon.api.complete = () => Promise.reject(new Error('down')) })()"); await p.click('#np-pay'); await signin(p); await p.wait_for_selector('text=We got your payment'); await p.evaluate("void 0")
    await p.reload(); await p.wait_for_timeout(300); ck(await p.locator('#np-pay').count() == 0, 'reload: still no pay button'); await done(c, p, 'paid reload')


async def reports(b, eng):
    c, p = await mk(b); await p.click('[data-round=r-sample-late] [data-act=r-more]'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await look(p, '17-more', eng); await p.click('text=Report this contest'); await signin(p); await p.wait_for_selector('[data-why]'); await p.wait_for_timeout(300)
    await look(p, '18-report', eng); ck(await p.get_attribute('#rp-go', 'aria-disabled') == 'true', 'needs a reason'); await p.click('#rp-go', force=True); ck(await p.locator('[data-why]').count() == 5, 'nothing sent')
    await p.click('[data-why=spam]'); await p.click('#rp-go'); await p.wait_for_selector('#toast.show >> text=Reported'); ck(await p.locator('[data-round=r-sample-late]').count() == 0, 'gone for me'); await p.reload(); await p.wait_for_selector('.av'); await p.wait_for_timeout(700); ck(await p.locator('[data-round=r-sample-late]').count() == 0, 'still gone after reload')
    await p.click('.hfoot >> text=Mine'); await p.wait_for_selector('text=Nothing here yet'); await p.click('[data-act=back]'); await p.wait_for_selector('#deck'); await done(c, p, 'report')


async def main(parts=None):
    parts = parts or {'looks': looks, 'home': home, 'write': writes, 'open': opens, 'report': reports}
    async with async_playwright() as pw:
        for eng in ENGINES:
            b = await getattr(pw, eng).launch()
            gate = asyncio.Semaphore(JOBS)

            async def part(name, run):
                async with gate:
                    print(eng, name, flush=True)
                    try: await run
                    except Exception as e: ck(False, f'{eng} {name}: crashed {str(e)[:700]}')
            todo = [(n, r(b, eng)) for n, r in parts.items() if n != 'looks' and (not ONLY or n in ONLY.split(','))]
            if not ONLY or 'looks' in ONLY.split(','): todo += [(f'looks {s}', parts['looks'](b, eng, s)) for s in SIZES]
            await asyncio.gather(*(part(n, r) for n, r in todo)) # every part has its own browser context
            await b.close()
    print(json.dumps({'checks': count, 'fail': len(fails)}))
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    asyncio.run(main())
