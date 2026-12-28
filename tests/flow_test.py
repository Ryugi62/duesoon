"""Flows people walk and ways they slip: double taps, lost answers, Back, keyboard, reading reviews.

Usage: python3 tests/flow_test.py BASE_URL [--shots DIR] [--engines chromium,webkit] [--only name,name] [--patience N]
--patience multiplies every wait limit, for a machine busy with other work.
"""
import asyncio, sys, os, json
from playwright.async_api import async_playwright

arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
BASE = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'http://localhost:8817/'
SHOTS, ENGINES, ONLY = arg('--shots', 'tests/shots'), arg('--engines', 'chromium,webkit').split(','), arg('--only', '')
CID = 'sample-hack-day'
SLOW = float(arg('--patience', '1'))
fails, count = [], 0


async def mk(b, q='', w=390, h=844, touch=True, theme='dark', hash='#/elsewhere'):
    c = await b.new_context(viewport={'width': w, 'height': h}, has_touch=touch, color_scheme=theme)
    p = await c.new_page(); p.errs = []; p.tag = f'{w} {theme}'
    p.set_default_timeout(7000 * SLOW)
    p.on('pageerror', lambda e: p.errs.append(str(e)))
    await p.goto(f'{BASE}?elsewhere=1&demo=1&theme={theme}{q}{hash}'); await p.wait_for_selector('.top'); await p.wait_for_timeout(450)
    return c, p

async def sign(p):
    await p.click('.top [data-act=signin]'); await p.click('[data-act=do-signin]'); await p.wait_for_selector('.av'); await p.wait_for_timeout(350)

async def fill(p):
    await p.click('[data-nav="2"]'); await p.wait_for_selector('#f-title')
    await p.fill('#f-title', 'Test Grant Round'); await p.fill('#f-url', 'https://example.org/t'); await p.fill('#f-deadline', '2027-01-18T23:59'); await p.click('[data-kind=grant]'); await p.fill('#f-prize', '$500'); await p.wait_for_timeout(120)

async def save(p, *ids):
    """Put contests straight into the saved list, as if saved before they closed."""
    await p.evaluate("""(ids) => { const {D} = __duesoon, k = 'duesoon-demo-store', db = JSON.parse(localStorage[k] || '{}'); const st = db['state/demo-kim_tae.json'] || {saved: {}, reminders: {}}; for (const i of ids) st.saved[i] = D.snapOf(DUESOON_DATA.contests.find(c => c.id === i)); db['state/demo-kim_tae.json'] = st; localStorage[k] = JSON.stringify(db); localStorage['duesoon-signed'] = '1'; }""", list(ids))
    await p.evaluate("location.hash = '#/saved'"); await p.reload(); await p.wait_for_selector('.swipe,.closed'); await p.wait_for_timeout(700)

H = lambda p: p.evaluate("location.hash || '#/elsewhere'")
T = lambda p, s='#app': p.inner_text(s)
paid = lambda p: p.evaluate("Object.keys(window.__demoPayments || {}).length")

async def cdp_swipe(p, sel, dx):
    """Finger drag through DevTools (Chromium only)."""
    b = await p.locator(sel).bounding_box(); s = await p.context.new_cdp_session(p)
    x, y = b['x'] + b['width'] * .7, b['y'] + b['height'] / 2
    await s.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for i in range(1, 11):
        await s.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x + dx * i / 10, 'y': y}]}); await p.wait_for_timeout(12)
    await s.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await p.wait_for_timeout(500)


async def run(b, eng):
    shot = lambda p, n: p.screenshot(path=f'{SHOTS}/{eng}-{p.tag.replace(" ", "-")}-{n}.png')
    def ck(ok, what):
        global count; count += 1
        if not ok: fails.append(f'{eng} {what}'); print('  FAIL', eng, what, flush=True)

    async def t_double():
        c, p = await mk(b); await sign(p); await fill(p)
        x = await p.locator('[data-act=pay]').bounding_box(); x, y = x['x'] + 100, x['y'] + 20
        await p.mouse.click(x, y); await p.wait_for_timeout(200); await p.mouse.click(x, y); await p.mouse.click(x, y)
        await p.wait_for_selector('text=Your link is live'); await p.wait_for_timeout(1500)
        n = await p.evaluate("Object.keys(JSON.parse(localStorage['duesoon-demo-store'])).filter(k => k.startsWith('listings/')).length")
        ck(await paid(p) == 1 and n == 1, f'1 double tap pay: {await paid(p)} payments, {n} listings')
        await p.click('text=View listing'); await p.wait_for_selector('.facts'); await p.click('[data-act=back]'); await p.wait_for_timeout(400)
        ck(await H(p) == '#/elsewhere' , f'back after View listing goes to Explore ({await H(p)})')
        await c.close()
        c, p = await mk(b); await sign(p); await p.locator('.row [data-act=save]').nth(3).click(); await p.wait_for_timeout(400); await p.click('[data-nav="1"]'); await p.wait_for_selector('[data-act=unlock]')
        await p.click('[data-act=unlock]'); await p.wait_for_timeout(150); await p.click('[data-act=unlock]'); await p.wait_for_timeout(3500)
        ck(await paid(p) == 1 and 'Unlimited' in await T(p), f'1 double tap unlock: {await paid(p)} payments'); ck(not p.errs, f'double errs {p.errs}'); await c.close()

    LOSE = "() => { const t = setInterval(() => { const k = Object.keys(window.__demoPayments || {})[0], q = k && __demoPayments[k]; if (q && q.transaction) { window.__lost = [k, q]; __demoPayments[k] = undefined; clearInterval(t); } }, 5); }"
    async def t_lost():
        c, p = await mk(b); await sign(p); await fill(p); await p.evaluate(LOSE); await p.click('[data-act=pay]'); await p.wait_for_timeout(2600)
        t = await T(p, '.ctr'); await shot(p, 'paid-server-lost')
        ck('We got your payment' in t and 'Nothing was charged' not in t and 'Try again' not in t, f'2 paid but server lost: {t[:80]!r}')
        await p.evaluate("() => { __demoPayments[__lost[0]] = __lost[1]; }"); await p.wait_for_timeout(5500)
        ck('Your link is live' in await T(p), '2 listing goes live by itself once the server answers'); await c.close()
        c, p = await mk(b); await sign(p); await p.locator('.row [data-act=save]').nth(3).click(); await p.wait_for_timeout(400); await p.click('[data-nav="1"]'); await p.wait_for_selector('[data-act=unlock]')
        await p.evaluate(LOSE); await p.click('[data-act=unlock]'); await p.wait_for_timeout(2600); t = await T(p, '#toast'); await shot(p, 'unlock-server-lost')
        ck('We got your payment' in t, f'2 unlock paid but lost: {t!r}'); ck(await p.locator('[data-act=unlock]').count() == 0, '2 no second unlock button')
        ck(not p.errs, f'lost errs {p.errs}'); await c.close()

    async def t_swipe():
        if eng != 'chromium': return
        c, p = await mk(b); ids = await p.evaluate("DUESOON_DATA.contests.filter(c => __duesoon.D.canRemind(c, Date.now())).slice(0, 3).map(c => c.id)")
        await save(p, *ids, CID); before = await p.evaluate("[...document.querySelectorAll('[data-swipe]')].map(e => e.dataset.swipe)")
        ck(await p.evaluate("getComputedStyle(document.querySelector('.swipe')).touchAction") == 'pan-y', '3 touch-action pan-y')
        ck(await p.locator(f'[data-swipe="{CID}"]').count() == 1, '3 closed row can be swiped')
        for i in (before[1], CID):
            await cdp_swipe(p, f'[data-swipe="{i}"] .row', -200); ck(await p.locator(f'[data-swipe="{i}"]').count() == 0, f'3 swipe removes {i}')
            await p.click('#toast-act'); await p.wait_for_timeout(200)
        ck(before == await p.evaluate("[...document.querySelectorAll('[data-swipe]')].map(e => e.dataset.swipe)"), 'undo keeps the order'); await c.close()

    async def t_review():
        c, p = await mk(b); await save(p, CID)
        ck('Leave a review' not in await T(p) and 'Closed Nov 28' in await T(p), '9-2 closed line'); await shot(p, 'saved-closed')
        await p.click('.rvh'); await p.wait_for_selector('[data-star]'); ck(await T(p, '#rvbar') == 'Still needed: stars, prizes, replies', '9-3 bar text all'); await shot(p, 'review-empty')
        await p.click('[data-star="4"]'); ck(await T(p, '#rvbar') == 'Still needed: prizes, replies', '9-3 bar text rest')
        await p.click('#postrv', force=True); await p.wait_for_timeout(600); await shot(p, 'review-hints')
        ck(await p.locator('.hint').all_inner_texts() == ['Pick one', 'Pick one'], '9-3 hints'); ck(await p.evaluate("document.activeElement.dataset.seg") == 'paid', '9-3 focus goes to prizes')
        await p.click('[data-seg=paid][data-v=yes]'); ck(await p.locator('.hint').count() == 1, '9-3 hint leaves once chosen'); await p.click('[data-seg=replied][data-v=no]'); await p.fill('#rt', 'first text')
        ck((await T(p, '#rvbar')).startswith('One review per'), '9-3 bar text ready')
        await p.click('#postrv'); await p.wait_for_selector('.rv'); await p.wait_for_timeout(300)
        ck('Review posted' in await T(p, '#toast.show'), 'posted toast is seen'); ck(await p.locator('.bar [data-act=remind]').count() == 0, '9-2 no bell on closed')
        await p.click('[data-act=back]'); await p.wait_for_timeout(500); ck(await H(p) == '#/saved', f'back after posting -> {await H(p)}')
        ck('You rated it ★ 4' in await T(p) and await p.locator('.rvh').count() == 0, '9-2 You rated it'); await shot(p, 'saved-rated')
        await p.reload(); await p.wait_for_selector('.past'); await p.wait_for_timeout(900); ck('You rated it ★ 4' in await T(p), '9-2 rated after reload')
        await p.evaluate(f"location.hash = '#/review/{CID}'"); await p.wait_for_selector('[data-star]')
        ck(await p.locator('[data-star].on').count() == 4 and await p.input_value('#rt') == 'first text', '4 my review filled in')
        await p.reload(); await p.wait_for_selector('[data-star]'); ck(await p.locator('[data-star].on').count() == 4 and await p.input_value('#rt') == 'first text', '4 filled in after reload')
        await p.click('text=Cancel'); await p.wait_for_timeout(400); ck(await H(p) == '#/saved', f'cancel -> {await H(p)}')
        await p.click('.past'); await p.wait_for_selector('.facts'); ck(await H(p) == f'#/c/{CID}', '9-2 row opens the contest'); await p.wait_for_selector('[data-act=write]')
        await p.click('[data-act=write]'); await p.wait_for_selector('[data-star]'); await p.click('[data-star="2"]'); await p.click('#postrv'); await p.wait_for_selector('.rv'); await p.wait_for_timeout(300)
        await p.click('[data-act=back]'); await p.wait_for_timeout(400); ck(await H(p) == '#/saved', f'back after editing from the contest -> {await H(p)}')
        await p.click('.past'); await p.wait_for_selector('.bar'); await p.click('.bar [data-act=save]'); await p.wait_for_timeout(400); ck(await p.get_attribute('.bar [data-act=save]', 'aria-pressed') == 'false', '9-2 unsave on contest')
        await p.click('.bar [data-act=save]'); ck(await p.get_attribute('.bar [data-act=save]', 'aria-pressed') == 'true', '9-2 save again'); ck(not p.errs, f'review errs {p.errs}'); await c.close()
        c, p = await mk(b, '&fail=reviews'); await save(p, CID); await p.click('.rvh'); await p.wait_for_selector("text=Couldn't load your review"); ck(await p.locator('#postrv').count() == 0, '4 no posting when mine is unknown'); await c.close()
        # signed out: write, then sign in at the end
        c, p = await mk(b, hash=f'#/review/{CID}'); await p.wait_for_selector('[data-star]'); await p.click('[data-star="5"]'); await p.click('[data-seg=paid][data-v=na]'); await p.click('[data-seg=replied][data-v=na]'); await p.click('#postrv'); await p.click('[data-act=do-signin]'); await p.wait_for_selector('.rv'); ck('you' in await T(p, '.rv >> nth=0'), 'review posts after signing in'); ck(not p.errs, f'signed-out review errs {p.errs}'); await c.close()

    async def t_mouse():
        c, p = await mk(b, w=520, h=736, touch=False); await sign(p); await p.click('[data-nav="2"]'); await p.wait_for_selector('#f-title')
        ck(await p.locator('.dtw.empty .ph').is_visible(), '9-4 pick date text'); await shot(p, 'post-empty')
        await p.click('#f-title')
        async def press(sel):
            x = await p.locator(sel).bounding_box(); await p.mouse.move(x['x'] + 40, x['y'] + 20); await p.mouse.down(); await p.wait_for_timeout(90); await p.mouse.up(); await p.wait_for_timeout(200)
        await press('[data-kind=grant]'); ck(await p.get_attribute('[data-kind=grant]', 'aria-checked') == 'true', '5 Grant picked on the first press'); ck(await p.locator('#h-title').count() == 1, '5 title hint still comes')
        await p.fill('#f-title', 'Abc grant'); ck(await p.locator('#h-title').count() == 0, 'hint goes away'); await p.click('#f-url'); await p.keyboard.type('http://x'); await press('#f-prize'); ck(await p.evaluate('document.activeElement.id') == 'f-prize', '5 prize gets focus')
        await p.focus('#f-deadline'); ck(not await p.locator('.dtw .ph').is_visible(), '9-4 our text hides on focus (mouse)')
        await p.click('[data-act=pay]', force=True); await p.wait_for_timeout(600); ck(await p.evaluate('document.activeElement.id') == 'f-url', '9-3 pay goes to first bad field'); ck(await paid(p) == 0, '9-3 no wallet')
        await p.fill('#f-deadline', '2027-01-18T23:59'); ck(await p.locator('.dtw.empty').count() == 0, '9-4 text gone with a value'); await p.fill('#f-deadline', ''); ck(await p.locator('.dtw.empty').count() == 1, '9-4 text back when cleared'); ck(not p.errs, f'mouse errs {p.errs}'); await c.close()

    async def t_chip():
        for theme in ('dark', 'light'):
            c, p = await mk(b, w=320, h=568, theme=theme)
            edge = lambda k: p.evaluate(f"(() => {{ const r = document.querySelector('[data-chip={k}]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth }})()")
            ck(await edge('reviews'), '9-1 Reviews chip visible at 320')
            await p.locator('[data-chip=big]').scroll_into_view_if_needed(); await p.click('[data-chip=big]'); await p.wait_for_timeout(200); ck(await edge('big'), '6 picked chip fully visible'); await shot(p, 'chip-big')
            await p.locator('[data-chip=reviews]').scroll_into_view_if_needed(); await p.click('[data-chip=reviews]'); await p.wait_for_timeout(500); await shot(p, 'reviews-big'); await c.close()

    async def t_past():
        for w, theme in ((390, 'dark'), (320, 'light'), (520, 'dark')):
            c, p = await mk(b, w=w, theme=theme); await p.click('[data-chip=reviews]'); await p.wait_for_selector('.st'); await shot(p, 'past')
            ck(await H(p) == '#/reviews' and await p.locator('.sheet').count() == 0, '9-1 opens without sign-in')
            s = await p.locator('.row .s').first.inner_text(); ck(s == ('★ 4.5 · 2 reviews' if w < 360 else '★ 4.5 · 2 reviews · 1 of 1 paid on time'), f'9-1 line {s!r}')
            ck([x.lower() for x in await p.locator('.sec').all_inner_texts()] == ['reviewed', 'no reviews yet'], '9-1 sections'); ck(await p.locator('#app .row .bm').count() == 0, '9-1 no bookmarks')
            ck(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), '9-1 no sideways scroll')
            await p.click('.row >> nth=0'); await p.wait_for_selector('.rv >> nth=1'); ck('Judges replied' in await T(p), '9-1 two taps to read reviews'); ck('past contests' not in await T(p), '9-1 no link on closed'); await shot(p, 'sample')
            await p.click('[data-act=back]'); await p.wait_for_selector('#find')
            await p.click('#find'); await p.keyboard.type('hack', delay=30); ck(await p.evaluate('document.activeElement.id') == 'find' and await p.input_value('#find') == 'hack', '9-1 typing keeps focus')
            await p.evaluate('scrollTo(0, 900)'); await p.wait_for_timeout(200); y = await p.evaluate('scrollY'); n = await p.evaluate("[...document.querySelectorAll('.row')].findIndex(r => r.getBoundingClientRect().top > 100)")
            await p.locator('.row').nth(n).click(); await p.wait_for_selector('.facts'); await p.click('[data-act=back]'); await p.wait_for_selector('#find'); await p.wait_for_timeout(300)
            ck(await p.input_value('#find') == 'hack' and abs(await p.evaluate('scrollY') - y) < 3, f'9-1 back keeps search and place ({y} -> {await p.evaluate("scrollY")})')
            await p.fill('#find', 'zzzz'); await p.wait_for_selector('text=No past contests match'); await shot(p, 'past-nomatch'); await p.click('text=Clear search'); ck(await p.evaluate('document.activeElement.id') == 'find' and await p.locator('.row').count() > 5, '9-1 clear search')
            await p.click('[data-chip=grant]'); ck('No past grants yet' in await T(p), '9-1 no past grants'); await p.click('text=Clear filters'); ck(await H(p) == '#/reviews' and await p.locator('.row').count() > 5, '9-1 clear filters stays in Reviews')
            await p.click('[data-chip=reviews]'); ck(await H(p) == '#/elsewhere', '9-1 chip off'); ck(not p.errs, f'past errs {p.errs}')
            await p.evaluate("location.hash = '#/c/' + DUESOON_DATA.contests.find(c => c.pi).id"); await p.click('text=Read reviews of past contests'); await p.wait_for_selector('#find'); ck(await H(p) == '#/reviews', '9-1 link from open contest'); await c.close()
        c, p = await mk(b, '&fail=reviews'); await p.click('[data-chip=reviews]'); await p.wait_for_selector("text=Couldn't load reviews"); t = (await p.locator('.sec').all_inner_texts()); ck([x.lower() for x in t] == ['closed'], f'9-1 failed: {t}'); await shot(p, 'past-failed'); await c.close()
        # past the first 60 rows
        c, p = await mk(b, hash='#/reviews'); await p.wait_for_selector('.st')
        for _ in range(8): await p.evaluate('scrollTo(0, 1e9)'); await p.wait_for_timeout(120)
        ck(await p.locator('.row').count() == await p.evaluate("DUESOON_DATA.contests.filter(c => __duesoon.D.isClosed(c, Date.now())).length"), '9-1 every past contest is reachable'); await c.close()

    async def t_small():
        c, p = await mk(b); await sign(p); await p.locator('.row [data-act=save]').nth(3).click(); await p.wait_for_timeout(500); await p.click('[data-nav="1"]'); await p.wait_for_selector('.swipe'); await p.reload()
        seen = []
        for _ in range(16): seen.append(await T(p)); await p.wait_for_timeout(60)
        ck(not any('Nothing saved' in s for s in seen) and await p.locator('.swipe').count() == 1, 'no Nothing saved flash on reload')
        await p.click('.av'); await p.click('[data-act=signout]'); await p.wait_for_timeout(300); await p.evaluate("location.hash = '#/saved'"); await p.wait_for_timeout(300); await shot(p, 'saved-signed-out')
        ck('Nothing saved' not in await T(p) and 'Sign in to see saved contests' in await T(p), 'signed-out Saved asks to sign in'); await c.close()
        c, p = await mk(b); await p.evaluate("location.hash = '#/about'"); await p.wait_for_timeout(200); await p.evaluate("location.hash = '#/elsewhere'"); await p.wait_for_selector('.chips')
        await p.click('.top [data-act=signin]'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await p.go_back(); await p.wait_for_timeout(400)
        ck(await p.locator('.sheet').count() == 0 and await H(p) == '#/elsewhere' and await p.locator('.chips').count() == 1, f'Back closes only the sheet ({await H(p)})'); await p.go_back(); await p.wait_for_timeout(300); ck(await H(p) == '#/about', 'next Back leaves')
        await p.evaluate("location.hash = '#/elsewhere'"); await p.wait_for_selector('.chips'); await p.click('.top [data-act=signin]'); await p.wait_for_selector('.sheet.open'); await p.click('text=Not now'); await p.wait_for_timeout(400); await p.go_back(); await p.wait_for_timeout(300); ck(await H(p) == '#/about', 'closing a sheet leaves no extra step')
        await p.evaluate("location.hash = '#/elsewhere'"); await p.wait_for_selector('.chips'); await p.click('[data-nav="1"]'); await p.click('[data-act=do-signin]'); await p.wait_for_selector('h1:has-text("Saved")'); await p.wait_for_timeout(400); ck(await H(p) == '#/saved', 'sign-in continues to Saved'); await p.go_back(); await p.wait_for_timeout(300); ck(await H(p) == '#/elsewhere', f'back from there ({await H(p)})')
        await p.evaluate("location.hash = '#/c/%'"); await p.wait_for_timeout(300); ck("isn't listed anymore" in await T(p) and not p.errs, f'broken link page {p.errs}'); await c.close()
        c, p = await mk(b, w=520, h=736, touch=False); await p.focus('.row .bm >> nth=1'); await p.keyboard.press('Enter'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(300)
        inside = []
        for k in ['Tab'] * 5 + ['Shift+Tab'] * 5: await p.keyboard.press(k); inside.append(await p.evaluate("!!document.activeElement.closest('.sheet')"))
        ck(all(inside), f'Tab stays in the sheet {inside}'); await p.keyboard.press('Escape'); await p.wait_for_timeout(300); ck((await p.evaluate("document.activeElement.getAttribute('aria-label')") or '').startswith('Save'), 'Esc returns focus'); ck(not p.errs, f'small errs {p.errs}'); await c.close()

    async def t_ten():
        """Design notes section 10 and the paid-then-reload listing."""
        OLD = f"""() => {{ const k = 'duesoon-demo-store', db = JSON.parse(localStorage[k] || '{{}}'); db['reviews/{CID}/demo-kim_tae.json'] = {{uid: 'demo-kim_tae', stars: 2, paid: 'no', replied: 'no', text: 'old one', at: Date.now() - 864e5}}; localStorage[k] = JSON.stringify(db); }}"""
        MINE = f"(JSON.parse(localStorage['duesoon-demo-store'] || '{{}}')['reviews/{CID}/demo-kim_tae.json'] || null)"
        REPLACE = 'You reviewed this before. Posting replaces it.'
        async def write(p, star):
            await p.click(f'[data-star="{star}"]'); await p.click('[data-seg=paid][data-v=na]'); await p.click('[data-seg=replied][data-v=na]')
        for w, theme in ((390, 'dark'), (320, 'light')):
            # ① unlock paid, server late: toast stays 5 s, banner says Unlocking…, a 4th reminder says the payment is in
            c, p = await mk(b, w=w, theme=theme); await sign(p)
            ids = await p.evaluate("DUESOON_DATA.contests.filter(c => __duesoon.D.canRemind(c, Date.now())).slice(0, 4).map(c => c.id)")
            for i in ids[:3]:
                await p.evaluate(f"location.hash = '#/c/{i}'"); await p.wait_for_selector('.bar [data-act=remind]'); await p.click('.bar [data-act=remind]'); await p.wait_for_timeout(450)
            await p.evaluate("location.hash = '#/saved'"); await p.wait_for_selector('[data-act=unlock]')
            await p.evaluate(LOSE); await p.click('[data-act=unlock]'); await p.wait_for_selector('#toast.show >> text=We got your payment', timeout=6000)
            await p.wait_for_timeout(4200); ck(await p.locator('#toast.show >> text=We got your payment').count() == 1, f'{p.tag} ① unlock toast still there after 4 s')
            await p.wait_for_timeout(1400); ck(await p.locator('#toast.show').count() == 0, f'{p.tag} ① unlock toast gone after 5 s')
            ban = await T(p, '.ban'); ck('Unlocking…' in ban and 'Payment received' not in ban, f'{p.tag} ① banner {ban!r}')
            ck(await p.evaluate("document.querySelector('.ban .note').getClientRects().length === 1 && document.querySelector('.ban .note').getBoundingClientRect().height < 26"), f'{p.tag} ① Unlocking… on one line')
            await shot(p, 'ten-unlocking')
            await p.evaluate(f"location.hash = '#/c/{ids[3]}'"); await p.wait_for_selector('.bar [data-act=remind]'); await p.click('.bar [data-act=remind]'); await p.wait_for_timeout(300)
            t = await T(p, '#toast'); ck(t.strip() == 'Your payment is in. Reminders are still unlocking.' and await p.locator('#toast-act').count() == 0, f'{p.tag} ① 4th reminder: {t!r}')
            await shot(p, 'ten-fourth'); ck(not p.errs, f'ten ① errs {p.errs}'); await c.close()
            # ③ finishing the sign-in: no Sign in at top right, same height; back if it fails
            c, p = await mk(b, '&slow=1500', w=w, theme=theme)
            await p.evaluate("localStorage['duesoon-signed'] = '1'"); await p.reload(); await p.wait_for_selector('.top')
            for hsh in ('#/elsewhere', '#/saved'):
                await p.evaluate(f"location.hash = '{hsh}'"); await p.wait_for_timeout(150)
                vis = await p.evaluate("(() => { const e = document.querySelector('.top [data-act=signin]'); return e ? getComputedStyle(e).visibility : 'none' })()")
                ck(vis == 'hidden', f'{p.tag} ③ Sign in hidden while signing on {hsh} ({vis})')
                ck(await p.evaluate("document.querySelector('.top [data-act=signin]').getBoundingClientRect().height") > 30, f'{p.tag} ③ top bar keeps its place')
                if hsh == '#/saved': await shot(p, 'ten-signing')
            await p.wait_for_selector('.av', timeout=9000); await c.close()
            c, p = await mk(b, '&slow=600', w=w, theme=theme)
            await p.add_init_script("window.__failMe = 1"); await p.evaluate("localStorage['duesoon-signed'] = '1'"); await p.reload(); await p.wait_for_selector('.top'); await p.wait_for_timeout(2200)
            vis = await p.evaluate("getComputedStyle(document.querySelector('.top [data-act=signin]')).visibility")
            ck(vis == 'visible', f'{p.tag} ③ Sign in back after sign-in fails ({vis})'); await c.close()
            # ④ signed out, write, sign in, earlier review exists: line under Post review stays, toast Not posted yet
            c, p = await mk(b, w=w, theme=theme, hash=f'#/review/{CID}'); await p.evaluate(OLD); await p.reload(); await p.wait_for_selector('[data-star]')
            await write(p, 5); await p.click('#postrv'); await p.click('[data-act=do-signin]')
            await p.wait_for_selector('#toast.show >> text=Not posted yet', timeout=6000)
            ck(await T(p, '#rvbar') == REPLACE, f'{p.tag} ④ line under button: {await T(p, "#rvbar")!r}')
            ck(await p.evaluate("document.getElementById('rvbar').getBoundingClientRect().height") < 26, f'{p.tag} ④ line fits one line')
            await shot(p, 'ten-replace'); await p.wait_for_timeout(3600)
            ck(await T(p, '#rvbar') == REPLACE, f'{p.tag} ④ line still there after the toast')
            ck((await p.evaluate(MINE))['text'] == 'old one', f'{p.tag} ④ not posted before the second press')
            await p.click('[data-star="1"]'); ck(await T(p, '#rvbar') == REPLACE, f'{p.tag} ④ still there after changing stars')
            await p.click('#postrv'); await p.wait_for_selector('.rv'); await p.wait_for_timeout(300)
            ck((await p.evaluate(MINE))['stars'] == 1, f'{p.tag} ④ second press posts'); ck(not p.errs, f'ten ④ errs {p.errs}'); await c.close()
            # ⑤ reading my review fails after sign-in: nothing posted, earlier review kept, pressing again reads again
            c, p = await mk(b, w=w, theme=theme, hash=f'#/review/{CID}'); await p.evaluate(OLD); await p.reload(); await p.wait_for_selector('[data-star]')
            await write(p, 5); await p.evaluate("window.__failReviewsSigned = 1"); await p.click('#postrv'); await p.click('[data-act=do-signin]'); await p.wait_for_timeout(2500)
            ck((await p.evaluate(MINE))['text'] == 'old one', f'{p.tag} ⑤ earlier review kept when it could not be read')
            t = await p.evaluate("document.getElementById('toast')?.innerText || ''"); ck("Couldn't check your earlier review. Try again." in t, f'{p.tag} ⑤ toast {t!r}')
            await shot(p, 'ten-check-failed')
            await p.evaluate("window.__failReviewsSigned = 0"); await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Not posted yet', timeout=6000)
            ck((await p.evaluate(MINE))['text'] == 'old one' and await T(p, '#rvbar') == REPLACE, f'{p.tag} ⑤ pressing again reads again and warns first'); await c.close()
            c, p = await mk(b, w=w, theme=theme, hash=f'#/review/{CID}'); await p.wait_for_selector('[data-star]')
            await write(p, 3); await p.evaluate("window.__failReviewsSigned = 1"); await p.click('#postrv'); await p.click('[data-act=do-signin]'); await p.wait_for_timeout(2500)
            ck(await p.evaluate(MINE) is None, f'{p.tag} ⑤ nothing posted while unknown')
            await p.evaluate("window.__failReviewsSigned = 0"); await p.click('#postrv'); await p.wait_for_selector('.rv', timeout=6000)
            ck((await p.evaluate(MINE) or {}).get('stars') == 3, f'{p.tag} ⑤ posts after reading again'); ck(not p.errs, f'ten ⑤ errs {p.errs}'); await c.close()
            # ⑥ sheet closed while signing in: the sign-in still finishes, and the next press must check first
            for how in ('Not now', 'outside', 'Escape', 'back'):
                for fail in (1, 0):
                    c, p = await mk(b, '&slow=800', w=w, theme=theme, hash=f'#/review/{CID}'); await p.evaluate(OLD); await p.reload(); await p.wait_for_selector('[data-star]')
                    await write(p, 5); await p.evaluate(f"window.__failReviewsSigned = {fail}"); await p.click('#postrv'); await p.click('[data-act=do-signin]'); await p.wait_for_timeout(150)
                    if how == 'Not now': await p.click('[data-act=close-sheet]')
                    elif how == 'outside': await p.mouse.click(w / 2, 60)
                    elif how == 'Escape': await p.keyboard.press('Escape')
                    else: await p.go_back()
                    await p.wait_for_timeout(3200); await p.click('#postrv')
                    want = "Couldn't check your earlier review. Try again." if fail else 'Not posted yet'; tag = f'{p.tag} ⑥ {how} read {"fails" if fail else "works"}'
                    try: await p.wait_for_selector(f'#toast.show >> text={want}', timeout=5000); ck(True, tag)
                    except Exception: ck(False, f'{tag}: toast {await T(p, "#toast")!r}')
                    ck((await p.evaluate(MINE))['text'] == 'old one', f'{tag}: earlier review kept')
                    if not fail and await p.locator('#rvbar').count(): ck(await T(p, '#rvbar') == REPLACE, f'{tag}: line under button')
                    if how == 'Not now': await shot(p, f'ten-closed-{fail}')
                    ck(not p.errs, f'{tag} errs {p.errs}'); await c.close()
            # ⑦ wrote one on another device after this form opened: the server refuses, the person is warned, then can replace
            c, p = await mk(b, w=w, theme=theme); await sign(p); await p.evaluate(f"location.hash = '#/review/{CID}'"); await p.wait_for_selector('[data-star]'); await write(p, 4)
            await p.evaluate(f"__duesoon.api.postReview({{contestId: '{CID}', stars: 2, paid: 'no', replied: 'no', text: 'old one'}})"); await p.click('#postrv')
            try: await p.wait_for_selector('#toast.show >> text=Not posted yet', timeout=5000); ck(True, '')
            except Exception: ck(False, f'{p.tag} ⑦ warned')
            ck((await p.evaluate(MINE))['text'] == 'old one', f'{p.tag} ⑦ earlier review kept')
            if await p.locator('#postrv').count(): await p.click('#postrv'); await p.wait_for_selector('.rv')
            ck((await p.evaluate(MINE))['stars'] == 4, f'{p.tag} ⑦ second press replaces'); await c.close()
        # paid for a listing, server lost, reload: the payment is still told on Post and Explore
        KEEP = "() => { const t = setInterval(() => { const k = Object.keys(window.__demoPayments || {})[0], q = k && __demoPayments[k]; if (q && q.transaction) { localStorage.__keep = JSON.stringify({[k]: q}); __demoPayments[k] = undefined; clearInterval(t); } }, 5); }"
        for start in ('#/post', '#/elsewhere'):
            for back in (False, True):
                c, p = await mk(b); await c.add_init_script("if (localStorage.__keep && localStorage.__up) window.__demoPayments = JSON.parse(localStorage.__keep)")
                await sign(p); await p.evaluate(KEEP); await fill(p); await p.click('[data-act=pay]'); await p.wait_for_selector('text=We got your payment', timeout=9000)
                if back: await p.evaluate("localStorage.__up = 1")
                await p.evaluate(f"history.replaceState(null, '', '{start}')"); await p.reload(); await p.wait_for_selector('.av'); seen = []
                for _ in range(40):
                    s = await p.evaluate("(document.querySelector('.ctr h2')?.innerText || '') + '|' + (document.querySelector('#toast.show')?.innerText || '') + '|' + !!document.querySelector('[data-act=pay]')")
                    if not seen or seen[-1] != s: seen.append(s)
                    await p.wait_for_timeout(150)
                txt = ' '.join(seen); tag = f'reload {start} server {"back" if back else "down"}'
                if start == '#/post':
                    ck('|true' not in txt, f'{tag}: no pay button {seen}')
                    ck(('Your link is live' if back else 'We got your payment') in txt, f'{tag}: {seen}')
                else:
                    ck(('Your listing is live' if back else 'We got your payment') in txt, f'{tag}: {seen}')
                if not back and start == '#/post': await shot(p, 'ten-reload-paid-post')
                ck(not p.errs, f'{tag} errs {p.errs}'); await c.close()

    async def t_paidearly():
        # paid for a listing, server lost, reload: Post tells it before sign-in finishes, and when sign-in fails; another person never sees it
        WATCH = "() => { window.__seen = []; new MutationObserver(() => { const s = (document.querySelector('.ctr h2')?.innerText || '') + '|' + !!document.querySelector('[data-act=pay]'); if (__seen.at(-1) !== s) __seen.push(s); }).observe(document, {childList: true, subtree: true}); }"
        for case in ('ok', 'signin-fails', 'someone-else'):
            c, p = await mk(b); await sign(p); await fill(p)
            await p.evaluate("() => { const t = setInterval(() => { const m = window.__demoPayments || {}, k = Object.keys(m)[0]; if (m[k]?.transaction) { m[k] = undefined; clearInterval(t); } }, 5); }")
            await p.click('[data-act=pay]'); await p.wait_for_selector('text=We got your payment', timeout=9000)
            if case == 'signin-fails': await c.add_init_script("window.__failMe = 1")
            if case == 'someone-else': await p.evaluate("localStorage['duesoon-paid'] = JSON.stringify(JSON.parse(localStorage['duesoon-paid']).map((x) => ({...x, uid: 'other'})))")
            await c.add_init_script(f'({WATCH})()'); await p.reload(); await p.wait_for_timeout(2500)
            seen = await p.evaluate('__seen'); shown = await p.locator('text=We got your payment').count(); pay = await p.locator('[data-act=pay]').count()
            if case == 'someone-else': ck(not shown and pay == 1, f'paidearly {case}: own empty form {seen}')
            else: ck(shown == 1 and not any(x.endswith('true') for x in seen), f'paidearly {case}: told from the first paint, no pay button {seen}')
            ck(not p.errs, f'paidearly {case} errs {p.errs}')
            if case == 'signin-fails':
                await shot(p, 'paid-signin-fails'); await p.evaluate("history.replaceState(null, '', '#/elsewhere')"); await p.reload(); await p.wait_for_timeout(1200)
                t = await p.evaluate("document.querySelector('#toast.show')?.innerText || ''"); ck('We got your payment' in t, f'paidearly Explore, sign-in fails: {t!r}')
            await c.close()

    async def t_paidonce():
        # paid for a listing, server lost, reload: no way through the app reaches a second payment (A24)
        KEEP = "() => { const t = setInterval(() => { const k = Object.keys(window.__demoPayments || {})[0], q = k && __demoPayments[k]; if (q && q.transaction) { localStorage.__keep = JSON.stringify({[k]: q}); __demoPayments[k] = undefined; clearInterval(t); } }, 5); }"
        UP = "() => { window.__demoPayments = {...window.__demoPayments, ...JSON.parse(localStorage.__keep)}; }"
        async def locked(p, what):
            await p.wait_for_timeout(350); t = await T(p)
            ck('We got your payment' in t and not await p.locator('[data-act=pay], #f-title').count(), f'{p.tag} paidonce {what}: {t[:90]!r}')
        async def size(w, th):
            for way in ('explore', 'back-link', 'tab-again', 'browser-back', 'no-reload', 'sign-out', 'fail-in', 'draft'):
                print('   ', w, way, flush=True); c, p = await mk(b, w=w, theme=th); await sign(p); await p.evaluate(KEEP); await fill(p); await p.click('[data-act=pay]'); await p.wait_for_selector('text=We got your payment', timeout=9000)
                if way == 'fail-in': await p.evaluate("localStorage.__fail = 1"); await c.add_init_script("if (localStorage.__fail) window.__failMe = 1")
                if way != 'no-reload':
                    await p.evaluate(f"history.replaceState(null, '', '{'#/elsewhere' if way in ('explore', 'fail-in', 'sign-out', 'draft') else '#/post'}')"); await p.reload(); await p.wait_for_selector('.top'); await p.wait_for_timeout(1300)
                if way == 'explore': await p.click('[data-nav="2"]'); await locked(p, way)
                if way in ('back-link', 'no-reload'): await p.click('text=Back to Explore'); await p.wait_for_timeout(300); await p.click('[data-nav="2"]'); await locked(p, way)
                if way == 'tab-again': await p.click('[data-nav="2"]'); await p.click('[data-nav="2"]'); await locked(p, way)
                if way == 'browser-back': await p.click('[data-nav="0"]'); await p.wait_for_timeout(200); await p.go_back(); await locked(p, way); await p.click('[data-nav="1"]'); await p.wait_for_timeout(200); await p.click('[data-nav="2"]'); await locked(p, way + ' via Saved')
                if way == 'fail-in':
                    await p.evaluate("() => { window.__failMe = 0; }"); await p.click('[data-nav="2"]'); await p.click('[data-act=do-signin]'); await p.wait_for_selector('.av'); await locked(p, way)
                if way == 'sign-out':
                    await p.click('.avb'); await p.click('[data-act=signout]'); await p.wait_for_timeout(300)
                    ck('We got your payment' not in await T(p), f'{p.tag} paidonce sign-out: nothing told to nobody')
                    await p.click('text=Contests elsewhere'); await p.click('[data-nav="2"]'); await p.click('[data-act=do-signin]'); await p.wait_for_selector('.av'); await locked(p, way)
                if way == 'draft':  # a form filled in signed out, sign-in happens on the pay button
                    await p.click('.avb'); await p.click('[data-act=signout]'); await p.wait_for_timeout(300); await p.evaluate("location.hash = '#/post'"); await p.wait_for_selector('#f-title')
                    await p.fill('#f-title', 'Second'); await p.fill('#f-url', 'https://example.org/2'); await p.fill('#f-deadline', '2027-01-18T23:59'); await p.click('[data-kind=grant]')
                    await p.click('[data-act=pay]'); await p.click('[data-act=do-signin]'); await p.wait_for_selector('.av'); await locked(p, way); await p.wait_for_timeout(1500); await locked(p, way + ' later')
                ck(await paid(p) <= (1 if way == 'no-reload' else 0), f'{p.tag} paidonce {way}: no new payment ({await paid(p)})')
                if way == 'explore': await shot(p, 'paidonce-post-tab')
                await p.evaluate(UP)
                try: await p.wait_for_selector('text=Your link is live', timeout=20000 * SLOW); ck(True, '')
                except Exception: ck(False, f'{p.tag} paidonce {way}: goes live once the server is back')
                await p.click('[data-nav="2"]'); await p.wait_for_timeout(300)
                ck(await p.locator('#f-title').count() == 1, f'{p.tag} paidonce {way}: saved, so the Post tab is a new form')
                ck(not p.errs, f'{p.tag} paidonce {way} errs {p.errs}'); await c.close()
        await asyncio.gather(size(390, 'dark'), size(320, 'light')) # separate browser contexts

    async def t_paidslow():
        # Pi Browser, sign-in never answers (15 s): Post and Explore both tell the money
        c = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, user_agent='Mozilla/5.0 PiBrowser')
        await c.add_init_script("window.Pi = { init() {}, authenticate: () => new Promise(() => {}), createPayment() {} }; localStorage['duesoon-signed'] = 'u1'; localStorage['duesoon-paid'] = JSON.stringify([{ id: 'x', txid: '7f3aaaaac91e', type: 'listing', uid: 'u1', at: Date.now() }])")
        for h in ('#/elsewhere', '#/post'):
            p = await c.new_page(); p.tag = '390 dark'; p.errs = []; p.on('pageerror', lambda e: p.errs.append(str(e))); await p.goto(f'{BASE}?elsewhere=1&theme=dark{h}')
            try: await p.wait_for_selector('#toast.show >> text=We got your payment' if h == '#/elsewhere' else '.ctr >> text=We got your payment', timeout=18000); await p.wait_for_timeout(0 if h == '#/elsewhere' else 15500); ck(True, '')
            except Exception: ck(False, f'paidslow {h}: money told')
            await shot(p, 'paidslow-' + ('explore' if h == '#/elsewhere' else 'post'))
            if h == '#/post': ck(await p.locator('text=We got your payment').count() == 1 and not await p.locator('[data-act=pay]').count(), 'paidslow post keeps it')
            ck(not p.errs, f'paidslow errs {p.errs}'); await p.close()
        await c.close()

    for n, f in list(locals().items()):
        if n.startswith('t_') and (not ONLY or n[2:] in ONLY.split(',')):
            try: await f()
            except Exception as e: ck(False, f'{n} stopped: {str(e)[:260]}')


async def main():
    os.makedirs(SHOTS, exist_ok=True)
    async with async_playwright() as pw:
        for eng in ENGINES:
            b = await getattr(pw, eng).launch(); await run(b, eng); await b.close()
    print(json.dumps({'checks': count, 'fail': len(fails)}))
    sys.exit(1 if fails else 0)

asyncio.run(main())
