"""Browser test: walks the 14 designed screens in demo mode and checks the flows.

Usage: python3 tests/ui_test.py BASE_URL [--shots DIR] [--engines chromium,webkit]
Demo mode (?elsewhere=1&demo=1) runs the real server rules in the browser with a fake Pi wallet.
"""
import asyncio, sys, json, os
from datetime import datetime, timedelta, timezone
from playwright.async_api import async_playwright
from sample import SAMPLE_ID, add_contests

BASE = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'http://localhost:8817/'
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else 'tests/shots'
ENGINES = (sys.argv[sys.argv.index('--engines') + 1] if '--engines' in sys.argv else 'chromium,webkit').split(',')
SIZES = [tuple(map(int, x.split('x'))) for x in (sys.argv[sys.argv.index('--sizes') + 1] if '--sizes' in sys.argv else '390x844,320x568,520x736').split(',')]
THEMES = (sys.argv[sys.argv.index('--themes') + 1] if '--themes' in sys.argv else 'dark,light').split(',')
fails, notes = [], []


def check(ok, what):
    (notes if ok else fails).append(what)
    if not ok:
        print('  FAIL', what)


async def page_for(browser, w, h, theme, q='', extra=()):
    ctx = await browser.new_context(viewport={'width': w, 'height': h}, color_scheme='light' if theme == 'light' else 'dark')
    await add_contests(ctx, *extra)
    pg = await ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    url = f'{BASE}?elsewhere=1&demo=1&theme={theme}{q}#/elsewhere'
    await pg.goto(url)
    await pg.evaluate('localStorage.clear()')
    await pg.goto(url)
    await pg.wait_for_selector('.top')
    return ctx, pg, errs


async def sign_in(pg):
    await pg.click('.top [data-act=signin]')
    await pg.click('[data-act=do-signin]')
    await pg.wait_for_selector('.av')


def due_in(days):
    return (datetime.now(timezone(timedelta(hours=9))) + timedelta(days=days)).strftime('%Y-%m-%d')


async def designer_fixes(browser, eng, w, h, theme):
    """Section 8 of the design notes: about link in sheets, balanced text, toast button height, contests closing today."""
    tag = f'{eng} {w} {theme}'
    today = [{'kind': 'hackathon', 'timeKnown': False, 'prizeUsd': 0, 'src': 'example.org', 'url': 'https://example.org/today', 'pi': False, 'id': f'today-{k}', 'name': f'Sample Closing Today {k}', 'due': due_in(0)} for k in (1, 2)]
    ctx, pg, errs = await page_for(browser, w, h, theme, extra=today)
    base = f'{BASE}?elsewhere=1&demo=1&theme={theme}'
    css = 'e => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return {h: r.height, size: c.fontSize, color: c.color, wrap: c.textWrapStyle || c.textWrap, mid: (r.left + r.right) / 2, bottom: r.bottom} }'
    sub = await pg.evaluate("() => { const e = document.createElement('i'); e.style.color = 'var(--sub)'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c }")
    foot = await pg.locator('.foot a').evaluate(css)
    check(foot['color'] == sub, f'{tag}: footer link uses the sub color')
    # 1 about link in the sign-in sheet
    await pg.click('.top [data-act=signin]'); await pg.wait_for_selector('.sheet.open'); await pg.wait_for_timeout(300)
    a = await pg.locator('.sheet a').evaluate(css)
    check(a['h'] >= 44 and a['size'] == '13px' and a['color'] == sub and abs(a['mid'] - w / 2) <= 1 and a['bottom'] <= h, f'{tag}: sheet about link 44 high, 13px, centered {a}')
    check(await pg.evaluate("document.querySelector('.sheet').lastElementChild.matches('a')"), f'{tag}: about link is last in the sheet')
    await pg.click('.sheet a'); await pg.wait_for_selector('.about')
    check(await pg.locator('.sheet, .dim').count() == 0, f'{tag}: about link closes the sheet')
    gap = await pg.evaluate("document.querySelector('.about p').getBoundingClientRect().top - document.querySelector('.about h1').getBoundingClientRect().bottom")
    check(gap == 8, f'{tag}: 8 under the About title ({gap})')
    await shot(pg, '16-about', eng, w, theme)
    await pg.click('[data-act=back]'); await pg.wait_for_selector('.chips')
    # 4 removed contest, open contest without reviews
    await pg.goto(base + '#/c/nope'); await pg.wait_for_selector('.ctr')
    check(await pg.inner_text('.ctr p') == 'It was removed, or the link is wrong.', f'{tag}: removed text')
    for s in ('.ctr h2', '.ctr p'):
        check('balance' in (await pg.locator(s).evaluate(css))['wrap'], f'{tag}: {s} balanced')
    await shot(pg, '17-removed', eng, w, theme)
    # 5 closing today: the bell says so without asking to sign in, and nothing turns on
    await pg.goto(base + '#/c/today-1'); await pg.wait_for_selector('.bar'); await pg.wait_for_selector('.bal')
    check('balance' in (await pg.locator('.bal').evaluate(css))['wrap'], f'{tag}: no-reviews line balanced')
    await pg.click('.bar [data-act=remind]'); await pg.wait_for_selector('#toast.show')
    check(await pg.inner_text('#toast') == 'Closes today, too late for a reminder' and await pg.locator('.sheet').count() == 0, f'{tag}: too-late toast, no sheet')
    check(await pg.get_attribute('.bar [data-act=remind]', 'aria-pressed') == 'false', f'{tag}: bell stays off')
    await shot(pg, '18-today-detail', eng, w, theme)
    await pg.goto(base + '#/elsewhere'); await pg.wait_for_selector('.chips'); await sign_in(pg)
    # today-1 saved without a reminder, today-2 with one set earlier, plus two that can still ring
    ids = await pg.evaluate("() => { const {S, D} = window.__duesoon; const now = Date.now(); const l = window.DUESOON_DATA.contests; const ring = l.filter(c => D.canRemind(c, now)).slice(0, 4); const st = {saved: {}, reminders: {}, unlimited: false}; for (const c of [...l.filter(c => c.id.startsWith('today-')), ...ring]) st.saved[c.id] = D.snapOf(c); st.reminders['today-2'] = 1; st.reminders[ring[0].id] = 1; st.reminders[ring[1].id] = 1; const db = JSON.parse(localStorage.getItem('duesoon-demo-store') || '{}'); db['state/demo-kim_tae.json'] = st; localStorage.setItem('duesoon-demo-store', JSON.stringify(db)); return ring.map(c => c.id); }")
    await pg.goto(base + '#/saved'); await pg.reload(); await pg.wait_for_selector('.av'); await pg.wait_for_selector('.swipe')
    sub1, sub2 = [await pg.inner_text(f'[data-swipe="{i}"] .s') for i in ('today-1', 'today-2')]
    check(sub1 == 'Closes today, too late for a reminder' and sub2 == 'Closes today', f'{tag}: saved lines today ({sub1} / {sub2})')
    check(await pg.locator('[data-swipe^="today-"] .togb').count() == 0, f'{tag}: no switch on today rows')
    check(await pg.evaluate("[...document.querySelectorAll('[data-swipe^=today-] .s')].every(e => e.scrollWidth <= e.clientWidth)"), f'{tag}: today line not cut')
    check('2 of 3 free' in await pg.inner_text('.ban'), f'{tag}: today reminder not counted')
    await pg.wait_for_timeout(300); await pg.evaluate("document.getElementById('toast')?.classList.remove('show')")
    await shot(pg, '19-saved-today', eng, w, theme)
    await pg.click(f'[data-swipe="{ids[2]}"] .togb'); await pg.wait_for_timeout(700)
    check('3 of 3 free' in await pg.inner_text('.ban') and await pg.get_attribute(f'[data-swipe="{ids[2]}"] .tog', 'aria-checked') == 'true', f'{tag}: third ringing reminder accepted by the server')
    # 3 toast button
    await pg.click(f'[data-swipe="{ids[3]}"] .togb'); await pg.wait_for_selector('#toast.show #toast-act'); await pg.wait_for_timeout(250)
    t = await pg.evaluate("[document.querySelector('#toast').offsetHeight, document.querySelector('#toast-act').offsetHeight]")
    check(t[0] == 58 and t[1] == 44, f'{tag}: toast 58 high, its button 44 {t}')
    await shot(pg, '20-toast', eng, w, theme)
    check(not errs, f'{tag}: no page errors 3 {errs[:2]}')
    await ctx.close()
    # 1 same link in the outside sheet
    ctx, pg, errs = await page_for(browser, w, h, theme, '&outside=1')
    await pg.click('.top [data-act=signin]'); await pg.click('[data-act=do-signin]'); await pg.wait_for_selector('text=Sign in works in Pi Browser'); await pg.wait_for_timeout(300)
    a = await pg.locator('.sheet a').evaluate(css)
    check(a['h'] >= 44 and a['bottom'] <= h, f'{tag}: outside sheet about link {a}')
    await pg.click('.sheet a'); await pg.wait_for_selector('.about')
    check(await pg.locator('.sheet').count() == 0, f'{tag}: outside sheet closes')
    await ctx.close()


async def closed_id(pg):
    return SAMPLE_ID


async def ringing(pg):
    """Listed contests that can still take a reminder (not closing today)."""
    return await pg.evaluate("[...document.querySelectorAll('.row [data-act=save]')].map(b => b.dataset.id).filter(id => window.__duesoon.D.canRemind(window.DUESOON_DATA.contests.find(c => c.id === id), Date.now()))")


async def overflow(pg):
    return await pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1")


async def small_text(pg):
    return await pg.evaluate("""[...document.querySelectorAll('body *')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType===3 && n.textContent.trim()) && e.offsetParent !== null && parseFloat(getComputedStyle(e).fontSize) < 12 && !e.closest('.dt')).map(e => e.textContent.trim().slice(0,30))""")


async def shot(pg, name, eng, w, theme):
    os.makedirs(SHOTS, exist_ok=True)
    await pg.wait_for_timeout(260)
    await pg.screenshot(path=f'{SHOTS}/{eng}-{w}-{theme}-{name}.png')
    check(not await overflow(pg), f'{eng} {w} {theme} {name}: no sideways scroll')
    st = await small_text(pg)
    check(not st, f'{eng} {w} {theme} {name}: no text under 12px {st[:3]}')


async def screens(browser, eng, w, h, theme):
    tag = f'{eng} {w} {theme}'
    ctx, pg, errs = await page_for(browser, w, h, theme)
    await shot(pg, '01-explore', eng, w, theme)
    # first row of each section visible, Pi section first
    check(await pg.locator('h2.sec').first.inner_text() == 'BUILT FOR PI APPS' or (await pg.locator('h2.sec').first.inner_text()).lower() == 'built for pi apps', f'{tag}: Pi section first')
    if w < 360:
        s = await pg.locator('.row .s').first.inner_text()
        check('minepi.com' not in s, f'{tag}: narrow subline drops source ({s})')
    # 3 sign-in sheet from bookmark
    await pg.locator('.row [data-act=save]').nth(1).click()
    await pg.wait_for_selector('.sheet.open')
    await shot(pg, '03-signin-sheet', eng, w, theme)
    # outside tap closes
    await pg.mouse.click(w // 2, 80)
    await pg.wait_for_timeout(300)
    check(await pg.locator('.sheet').count() == 0, f'{tag}: tap outside closes sheet')
    # sign in from bookmark: the bookmark turns on after sign-in
    target = pg.locator('.row [data-act=save]').nth(1)
    tid = await target.get_attribute('data-id')
    await target.click()
    await pg.click('[data-act=do-signin]')
    await pg.wait_for_selector('.av')
    await pg.wait_for_timeout(100)
    check(await pg.locator(f'.row [data-act=save][data-id="{tid}"]').get_attribute('aria-pressed') == 'true', f'{tag}: A4 save turns on after sign-in')
    # tap latency
    ms = await pg.evaluate("""() => { const b = document.querySelectorAll('.row [data-act=save]')[2]; const t = performance.now(); b.click(); const on = b.getAttribute('aria-pressed'); return [performance.now() - t, on]; }""")
    check(ms[0] < 100 and ms[1] == 'true', f'{tag}: save shows within 100ms ({ms[0]:.1f}ms)')
    await pg.wait_for_timeout(600)
    await shot(pg, '02-explore-signed', eng, w, theme)
    # 4 detail with reviews (closed contest, two users)
    cid = await closed_id(pg)
    await pg.goto(f'{BASE}?elsewhere=1&demo=1&theme={theme}#/review/{cid}')
    await pg.wait_for_selector('.av, .top')
    await pg.wait_for_selector('[data-star]', timeout=5000)
    await shot(pg, '07-review-empty', eng, w, theme)
    check(await pg.get_attribute('#postrv', 'aria-disabled') == 'true', f'{tag}: A7 post disabled before stars')
    await pg.click('[data-star="4"]'); await pg.click('[data-seg=paid][data-v=yes]'); await pg.click('[data-seg=replied][data-v=yes]')
    await pg.fill('#rt', 'Judges replied on Discord within a day. Prize arrived 3 weeks after results.')
    await shot(pg, '07-review-filled', eng, w, theme)
    await pg.click('#postrv')
    await pg.wait_for_selector('.rv', timeout=5000)
    await shot(pg, '04-detail-closed', eng, w, theme)
    check('3 reviews' in await pg.inner_text('body'), f'{tag}: review shows')
    # open contest detail
    oid = await pg.evaluate("window.DUESOON_DATA.contests.find(c => c.pi).id")
    await pg.goto(f'{BASE}?elsewhere=1&demo=1&theme={theme}#/c/{oid}')
    await pg.wait_for_selector('.facts'); await pg.wait_for_timeout(500)
    check(await pg.locator('[data-act=write]').count() == 0, f'{tag}: A7 no write button on open contest')
    await pg.click('.bar [data-act=remind]')
    check(await pg.get_attribute('.bar [data-act=remind]', 'aria-pressed') == 'true', f'{tag}: reminder on from detail')
    await shot(pg, '04-detail-open', eng, w, theme)
    # 5 saved
    await pg.goto(f'{BASE}?elsewhere=1&demo=1&theme={theme}#/saved')
    await pg.wait_for_selector('.av'); await pg.wait_for_selector('h1'); await pg.wait_for_timeout(300)
    await shot(pg, '05-saved', eng, w, theme)
    # 9 post
    await pg.goto(f'{BASE}?elsewhere=1&demo=1&theme={theme}#/post')
    await pg.wait_for_selector('#f-title')
    check(await pg.inner_text('h1') == 'Add a contest link' and await pg.inner_text('[data-nav="2"]') == 'Add a link' and await pg.inner_text('[data-act=pay]') == 'Pay 1 Pi and add link' and 'For a contest held on another site.' in await pg.inner_text('#app'), f'{tag}: A26 says it adds a link')
    box = await pg.locator('text=Run one in Duesoon instead').bounding_box()
    check(box['height'] >= 44, f'{tag}: A26 link is 44 high {box}')
    await pg.click('text=Run one in Duesoon instead'); await pg.wait_for_selector('#np-prompt')
    check(await pg.evaluate('location.hash') == '#/new', f'{tag}: A26 leads to opening one here')
    await pg.go_back(); await pg.wait_for_selector('#f-title')
    check(await pg.get_attribute('[data-act=pay]', 'aria-disabled') == 'true', f'{tag}: A9 pay disabled when empty')
    await pg.click('[data-act=pay]', force=True); await pg.wait_for_timeout(100)
    hc = await pg.locator('.hint').count()
    check(hc >= 3, f'{tag}: A9 hints after pay tap ({hc}, sheet {await pg.locator(".sheet").count()}, toast {await pg.locator("#toast.show").count()})')
    await pg.fill('#f-title', 'Open Source Grants — Winter round')
    await pg.fill('#f-url', 'https://example.org/grants')
    await pg.fill('#f-deadline', '2027-01-18T23:59')
    await pg.click('[data-kind=grant]')
    await pg.fill('#f-prize', 'Up to $10,000')
    await pg.wait_for_timeout(100)
    check(await pg.get_attribute('[data-act=pay]', 'aria-disabled') == 'false', f'{tag}: pay enabled when filled')
    await shot(pg, '09-post', eng, w, theme)
    await pg.click('[data-act=pay]')
    await pg.wait_for_selector('.spin', timeout=5000)
    await shot(pg, '10-confirming', eng, w, theme)
    await pg.wait_for_selector('text=Your link is live', timeout=6000)
    await shot(pg, '11-live', eng, w, theme)
    await pg.click('text=View listing')
    await pg.wait_for_selector('h1')
    check('Open Source Grants' in await pg.inner_text('h1'), f'{tag}: A10 listing opens')
    await pg.goto(f'{BASE}?elsewhere=1&demo=1&theme={theme}#/elsewhere')
    await pg.wait_for_selector('.chips')
    await pg.click('[data-chip=grant]')
    await pg.wait_for_selector('.tag', timeout=5000)
    check(await pg.locator('.tag', has_text='Listed by host').count() >= 1, f'{tag}: listing in Explore with tag')
    await shot(pg, '14b-grants-host', eng, w, theme)
    check(not errs, f'{tag}: no page errors {errs[:2]}')
    await ctx.close()

    # 6 saved empty, 14 filter empty
    ctx, pg, errs = await page_for(browser, w, h, theme)
    await sign_in(pg)
    await pg.click('[data-nav="1"]'); await pg.wait_for_selector('text=Nothing saved yet')
    await shot(pg, '06-saved-empty', eng, w, theme)
    await pg.click('[data-nav="0"]'); await pg.wait_for_selector('.chips')
    await pg.click('[data-chip=grant]'); await pg.click('[data-chip=big]')
    await pg.wait_for_selector('text=Clear filters')
    await shot(pg, '14-filter-empty', eng, w, theme)
    check('No grants over $10k right now' in await pg.inner_text('body'), f'{tag}: A12 empty text')
    await pg.click('text=Clear filters')
    check(await pg.locator('.row').count() > 5, f'{tag}: clear filters brings list back')
    # quota A6
    for i in (await ringing(pg))[:4]:
        await pg.click(f'.row [data-act=save][data-id="{i}"]')
    await pg.wait_for_timeout(700)
    await pg.click('[data-nav="1"]'); await pg.wait_for_selector('.togb')
    togs = pg.locator('.togb')
    for i in range(4):
        await togs.nth(i).click(); await pg.wait_for_timeout(50)
    on = await pg.locator('.tog[aria-checked=true]').count()
    check(on == 3, f'{tag}: A6 only 3 free reminders on ({on})')
    check('free reminders used' in await pg.inner_text('#toast'), f'{tag}: A6 toast offers unlock')
    await pg.wait_for_timeout(600)
    await shot(pg, '05-saved-full', eng, w, theme)
    await pg.click('.ban [data-act=unlock]')
    await pg.wait_for_selector('[data-act=unlock]', state='detached', timeout=6000)
    await togs.nth(3).click(); await pg.wait_for_timeout(100)
    check(await pg.locator('.tog[aria-checked=true]').count() == 4, f'{tag}: 4th reminder after unlock')
    check(not errs, f'{tag}: no page errors 2 {errs[:2]}')
    await ctx.close()

    # 12 cancelled, 13 offline, 15 outside, failed save revert
    ctx, pg, errs = await page_for(browser, w, h, theme, '&pay=cancel')
    await sign_in(pg)
    await pg.goto(f'{BASE}?elsewhere=1&demo=1&pay=cancel&theme={theme}#/post'); await pg.wait_for_selector('#f-title')
    await pg.fill('#f-title', 'Keep me'); await pg.fill('#f-url', 'https://example.org/x'); await pg.fill('#f-deadline', '2027-02-01T12:00'); await pg.click('[data-kind=hackathon]')
    await pg.click('[data-act=pay]'); await pg.wait_for_selector('text=Payment cancelled', timeout=5000)
    await shot(pg, '12-cancelled', eng, w, theme)
    await pg.click('text=Try again')
    check(await pg.input_value('#f-title') == 'Keep me', f'{tag}: A10 cancel keeps form')
    await ctx.close()

    ctx, pg, errs = await page_for(browser, w, h, theme, '&offline=1')
    await pg.wait_for_selector('text=Offline.', timeout=5000)
    await shot(pg, '13-offline', eng, w, theme)
    check(await pg.locator('.row').count() > 5, f'{tag}: A11 list stays offline')
    await ctx.close()

    ctx, pg, errs = await page_for(browser, w, h, theme, '&outside=1')
    await pg.click('.top [data-act=signin]'); await pg.click('[data-act=do-signin]')
    await pg.wait_for_selector('text=Sign in works in Pi Browser')
    await shot(pg, '15-outside', eng, w, theme)
    await ctx.close()

    ctx, pg, errs = await page_for(browser, w, h, theme, '&fail=save')
    await sign_in(pg)
    b = pg.locator('.row [data-act=save]').nth(1)
    await b.click()
    check(await b.get_attribute('aria-pressed') == 'true', f'{tag}: optimistic on')
    await pg.wait_for_timeout(700)
    check(await b.get_attribute('aria-pressed') == 'false', f'{tag}: failed save reverts')
    check("Couldn't save" in await pg.inner_text('#toast'), f'{tag}: failed save toast')
    await ctx.close()


async def main():
    async with async_playwright() as p:
        for eng in ENGINES:
            browser = await getattr(p, eng).launch()
            for w, h in SIZES:
                for theme in THEMES:
                    print(eng, w, theme)
                    try:
                        await screens(browser, eng, w, h, theme)
                        await designer_fixes(browser, eng, w, h, theme)
                    except Exception as e:
                        check(False, f'{eng} {w} {theme}: crashed {str(e)[:900]}')
            await browser.close()
    print(json.dumps({'checks': len(notes) + len(fails), 'fail': len(fails)}))
    for f in fails:
        print('FAIL', f)
    sys.exit(1 if fails else 0)

asyncio.run(main())
