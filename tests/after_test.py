"""Screens after a contest closes: picking, the prize, results, Mine, reports, reviews.

Usage: python3 tests/after_test.py BASE_URL [--shots DIR] [--engines chromium,webkit] [--sizes 390x844,...] [--only flow,looks,whole390dark,...] [--patience N] [--jobs N]
"""
import asyncio, json, sys, time
import posters_test as P
from posters_test import ck, look, T, H, signin, LONG, KO, LONG_Q, WORD, BASE, SLOW

ONLY = [x for x in P.ONLY.split(',') if x]
DAY = 86400000
ADDR = 'GDEMO' + 'A' * 51
ME, NAME = 'demo-kim_tae', 'kim_tae'


def contest(rid, *, host='made-up-h', host_name='sample_mira', prompt='Name my coffee cart', details='', prize=5, color='#84C5FF', closes=-2, lines=(), pick=None, stage=None, hide=(), extra=None):
    """Files of one contest. lines: (uid, name, text). stage: how far the prize got."""
    now = int(time.time() * 1000); at = f'rounds/{rid}/'; end = int(now + closes * DAY)
    d = {f'{at}round.json': dict(id=rid, uid=host, host=host_name, prompt=prompt, details=details, prize=prize, color=color, closes=end, at=end - 7 * DAY, txid='')}
    for i, (uid, name, text) in enumerate(lines): d[f'{at}entry/{uid}.json'] = dict(id=f'{rid}-e{i}', uid=uid, username=name, text=text, at=end - 9000000 + i, edited=now)
    if pick is not None:
        u, n, t = lines[pick]; d[f'{at}pick.json'] = dict(entryId=f'{rid}-e{pick}', uid=u, username=n, text=t, at=min(now, end + 3600000))
        k = ['address', 'sending', 'sent', 'notyet', 'received', 'forgot'].index(stage or 'address')
        if k >= 1: d[f'{at}wallet.json'] = dict(address=ADDR, at=now - 7200000)
        if 2 <= k <= 4: d[f'{at}sent.json'] = dict(at=now - 3600000)
        if k == 3: d[f'{at}notyet.json'] = dict(at=now - 1800000)
        if k >= 4: d[f'{at}received.json'] = dict(at=now - 600000)
    for t in hide:
        for w in 'abc': d[f'{at}report/{t}/made-up-r{w}.json'] = dict(why='spam', at=now)
    d.update(extra or {})
    return d


MADE = [('made-up-1', 'sample_ana', 'Second Cup'), ('made-up-2', 'sample_joon', 'Wheelie Good Coffee'), ('made-up-3', 'sample_noor', 'Slow Drip'), ('made-up-4', 'sample_leo', 'Cart Blanche'), ('made-up-5', 'sample_ivy', 'Bean There'), ('made-up-6', 'sample_tom', 'Stop & Sip')]
MINE = [(ME, NAME, 'Cart Blanche')] + MADE[:3]


signed = lambda p: p.wait_for_function('window.__duesoon?.S.user')


async def mk(b, files, hash='', w=390, h=844, theme='dark', q='', user=True):
    c = await b.new_context(viewport={'width': w, 'height': h}, has_touch=True, color_scheme=theme)
    p = await c.new_page(); p.errs = []; p.tag = f'{w}x{h} {theme}'; p.set_default_timeout(7000 * SLOW)
    p.on('pageerror', lambda e: p.errs.append(str(e)))
    await c.add_init_script("if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('duesoon-demo-store', %s); %s }" % (json.dumps(json.dumps(files)), "localStorage.setItem('duesoon-signed', '%s');" % ME if user else ''))
    await p.goto(f'{BASE}?demo=1&slow=30&theme={theme}{q}{hash}')
    await p.wait_for_selector('#app .po, #app .scr, #app .top')
    if user: await signed(p)
    await p.wait_for_selector('.po.wait', state='detached'); await p.wait_for_timeout(250)
    return c, p

done = P.done
stage = lambda p, rid: p.evaluate("async id => (await window.__duesoon.api.round(id)).round.stage", rid)


async def form(p, prize, had=False):
    """The review form of a contest held here: what it asks and what it still waits for."""
    t = await T(p); ck(('Did your prize come on time?' in t) == prize and 'Were prizes paid' not in t and 'organizers reply' not in t, f'asks {t[:200]}')
    ck(await p.eval_on_selector_all('[data-seg]', 'l => l.map(b => b.textContent)') == (['Yes', 'No'] if prize else []), 'Yes and No only')
    ck(await p.get_attribute('#rt', 'placeholder') == 'What was it like to enter?', 'words in the box')
    if not had: ck(await T(p, '#rvbar') == ('Still needed: stars, prize' if prize else 'Still needed: stars'), await T(p, '#rvbar'))

async def menu_of(p):
    if not await p.locator('.sheet.open').count(): await p.click('[data-act=r-menu]'); await p.wait_for_selector('.sheet.open')
    return await p.eval_on_selector_all('.sheet button', 'l => l.map(b => b.textContent.trim())')

kept = lambda p: p.evaluate("id => JSON.parse(localStorage['duesoon-demo-store'])[`reviews/r-t/${id}.json`]", ME)


async def reviews(b, eng):
    """Reviews of a contest held here, at both phone widths: someone not picked, the winner, and someone picked after writing one. Saved, then edited."""
    for w, h in ((390, 844), (320, 640)):
        for theme in ('dark', 'light'):
            c, p = await mk(b, contest('r-t', lines=[MADE[0], (ME, NAME, 'Second Cup')], pick=0, stage='received', details='Two words are best.'), '#/r/r-t', w, h, theme); tag = f'{w} {theme}'
            ck(await menu_of(p) == ['Details', 'Share this contest', 'Report the picked entry', 'Report this contest', 'Close'], f'menu {await menu_of(p)}'); await p.wait_for_timeout(250); await look(p, f'r1-menu-{theme}', eng); await p.click('text=Close >> nth=-1'); await p.wait_for_timeout(350)
            await p.click('.und >> text=Reviews'); await p.click('text=Write a review'); await p.wait_for_selector('[data-star]'); await form(p, False); await look(p, f'r2-form-entrant-{theme}', eng)
            await p.click('[data-star="3"]'); await p.fill('#rt', 'Quick to enter.'); await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Review posted'); k = await kept(p); ck([k['stars'], k['paid'], k['replied'], k['text']] == [3, 'na', 'na', 'Quick to enter.'], f'{tag} entrant saved {k}')
            await p.click('text=Edit your review'); await p.wait_for_selector('[data-star]'); await form(p, False, True); ck(await p.input_value('#rt') == 'Quick to enter.', 'filled in'); await p.click('[data-star="4"]'); await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Review posted'); ck((await kept(p))['stars'] == 4, f'{tag} entrant edited'); await done(c, p, 'entrant')
            old = {f'reviews/r-t/{ME}.json': dict(stars=4, paid='na', replied='na', text='Before the pick.', uid=ME, at=1)}
            c, p = await mk(b, contest('r-t', lines=MINE, pick=0, stage='received', extra=old), '#/r/r-t/reviews', w, h, theme); await p.click('text=Edit your review'); await p.wait_for_selector('[data-star]'); await form(p, True, True)
            ck(await T(p, '#rvbar') == 'Still needed: prize' and await p.locator('[data-seg][aria-pressed=true]').count() == 0, f'{tag} asked again'); await look(p, f'r3-form-again-{theme}', eng); await p.click('#postrv', force=True); await p.wait_for_timeout(200); ck((await kept(p))['paid'] == 'na', 'not saved without it')
            await p.click('[data-v=no]'); await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Review posted'); k = await kept(p); ck([k['stars'], k['paid'], k['replied'], k['text']] == [4, 'no', 'na', 'Before the pick.'], f'{tag} winner saved {k}')
            await p.click('text=Edit your review'); await p.wait_for_selector('[data-star]'); ck(await p.get_attribute('[data-v=no]', 'aria-pressed') == 'true', 'answer filled in'); await p.click('[data-v=yes]'); await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Review posted'); ck((await kept(p))['paid'] == 'yes', f'{tag} winner edited'); await look(p, f'r4-reviews-{theme}', eng); await done(c, p, 'winner review')
            for who, kw in (('winner', dict(lines=MINE, pick=0, stage='sent')), ('host', dict(lines=MADE, pick=0, stage='sent', host=ME, host_name=NAME))):
                c, p = await mk(b, contest('r-t', **kw), '#/r/r-t', w, h, theme); m = await menu_of(p); ck(m[:2] == ['All entries', 'Reviews'] and not await p.locator('.und').count(), f'{who} mid-prize keeps both {m}'); await done(c, p, who)
    # once mine is posted, the contest page no longer asks for one (B27)
    c, p = await mk(b, contest('r-t', lines=MINE, pick=0, stage='received'), '#/r/r-t'); ck('Write one' in await T(p, '.und'), 'asks before'); await p.click('.und >> text=Reviews'); await p.click('text=Write a review'); await p.wait_for_selector('[data-star]')
    await p.click('[data-star="5"]'); await p.click('[data-v=yes]'); await p.click('#postrv'); await p.wait_for_selector('text=Edit your review'); await p.click('[data-act=back]'); await p.wait_for_selector('.und'); ck('Write one' not in await T(p, '.und') and 'Read' in await T(p, '.und'), 'no longer asks after')
    # the app opened anew, never going to the reviews page: by link, and from Results.
    for path in ('#/r/r-t', '#/results'):
        await p.goto(f'{BASE}?demo=1&slow=30&anew={path[4]}{path}'); await signed(p) # another address loads the app from nothing; same tab: a new one would be seeded again
        ck(await kept(p) is not None, 'my review is still there')
        if path == '#/results': await p.click('text=Cart Blanche')
        await p.wait_for_selector('.und'); await p.wait_for_timeout(700); t = await T(p, '.und'); ck('Write one' not in t and 'Read' in t, f'opened anew {path} {t}')
    await done(c, p, 'reviewed')
    c, p = await mk(b, contest('r-t', lines=MINE, pick=0, stage='received'), '#/r/r-t'); await p.reload(); await signed(p); await p.wait_for_selector('.und'); await p.wait_for_timeout(700); ck('Write one' in await T(p, '.und'), 'not reviewed: still asks when opened anew'); await done(c, p, 'not reviewed')
    # signed out on the form's own address: signing in shows what the winner is asked before anything is saved
    c, p = await mk(b, contest('r-t', lines=MINE, pick=0, stage='received'), '#/review/r-t', user=False); await p.click('[data-star="5"]'); await p.click('#postrv'); await signin(p); await p.wait_for_selector('text=Did your prize come on time?'); await p.wait_for_timeout(300); ck(await kept(p) is None, 'nothing saved yet'); ck(await T(p, '#rvbar') == 'Still needed: prize', await T(p, '#rvbar'))
    await p.click('[data-v=yes]'); await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Review posted'); ck((await kept(p))['paid'] == 'yes', 'then saved'); await done(c, p, 'signed out winner')
    c, p = await mk(b, contest('r-t', lines=[MADE[0], (ME, NAME, 'Second Cup')], pick=0, stage='received'), '#/review/r-t', user=False); await p.click('[data-star="5"]'); await p.click('#postrv'); await signin(p); await p.wait_for_selector('#toast.show >> text=Review posted'); ck((await kept(p))['paid'] == 'na', 'someone else: saved at once'); await done(c, p, 'signed out entrant')


async def host(b, eng):
    """The host: reads, picks once, waits for the address, sends. Nothing happens by one tap."""
    c, p = await mk(b, contest('r-t', host=ME, host_name=NAME, lines=MADE), '#/mine')
    ck('Closed. 6 lines to read' in await T(p) and 'You’re the host' in await T(p), 'Mine says it is my turn'); await p.click('text=Pick a winner'); await p.wait_for_selector('#px')
    ck(await T(p, '#pk-n') == '1 of 6', 'starts at the first'); await p.keyboard.press('ArrowRight'); await p.wait_for_timeout(450); await p.keyboard.press('ArrowRight'); await p.wait_for_timeout(450); ck(await T(p, '#pk-n') == '3 of 6', f'arrow keys {await T(p, "#pk-n")}')
    await p.locator('[data-entry=r-t-e2] [data-act=p-next]').click(); await p.wait_for_timeout(450); ck(await T(p, '#pk-n') == '4 of 6', 'the words at the corner go on too')
    await p.evaluate("(() => { const x = document.getElementById('px'); x.scrollTo({ left: x.clientWidth * 4, behavior: 'instant' }) })()"); await p.wait_for_timeout(250); ck(await T(p, '#pk-n') == '5 of 6', 'a swipe is followed'); await p.keyboard.press('ArrowLeft'); await p.wait_for_timeout(450)
    await p.evaluate("window.__failPath = 'pick'"); await p.click('[data-act=p-ask]'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await look(p, '1-pick-confirm', eng)
    ck('Pick “Cart Blanche”?' in await T(p, '.sheet') and 'sample_leo wins 5 Pi' in await T(p, '.sheet'), 'asks once more'); ck(await stage(p, 'r-t') == 'picking', 'nothing yet')
    await p.click('[data-act=p-go]'); await p.wait_for_selector('#toast.show >> text=Couldn’t save your pick'); ck(await T(p, '#pk-n') == '4 of 6', 'failed: same line on screen')
    await p.evaluate("window.__failPath = ''"); await p.click('[data-act=p-ask]'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250)
    ms = await p.evaluate("(() => { const t = performance.now(); document.querySelector('[data-act=p-go]').click(); return [performance.now() - t, document.querySelector('[data-act=p-ask]').textContent] })()"); ck(ms[0] < 100 and ms[1] == 'Picking', f'says Picking at once {ms}')
    await p.wait_for_selector('text=Waiting for the winner’s wallet address'); ck(await p.locator('.po .btn').count() == 0 and 'sample_leo won' in await T(p), 'no address: nothing to press')
    await p.evaluate("async a => { const s = JSON.parse(localStorage['duesoon-demo-store']); s['rounds/r-t/wallet.json'] = { address: a, at: Date.now() }; localStorage['duesoon-demo-store'] = JSON.stringify(s) }", ADDR); await p.reload(); await p.wait_for_selector('text=Send 5 Pi to sample_leo')
    await p.wait_for_selector('text=GDEM…AAAA'); await p.click('text=I sent 5 Pi'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); ck(await stage(p, 'r-t') == 'sending', 'asked first'); await p.click('text=Yes, I sent it'); await p.wait_for_selector('text=Waiting for sample_leo to confirm')
    ck('received' not in (await T(p, '.po')).lower(), 'the host cannot make it received'); await p.click('[data-act=back]'); await p.wait_for_selector('text=Nothing to do'); ck('Waiting for the winner to confirm' in await T(p), 'Mine: waiting'); await done(c, p, 'host')
    # seven or more: a list to choose from
    c, p = await mk(b, contest('r-t', host=ME, host_name=NAME, lines=MADE + [('made-up-7', 'sample_kai', 'Press Here'), ('made-up-8', 'sample_mia', 'Grounds for Joy')], hide=['r-t-e0']), '#/r/r-t'); ck(await T(p, '#pk-n') == '1 of 7', 'a hidden line is not offered')
    await p.click('text=See all'); await p.wait_for_selector('.pr'); await look(p, '2-pick-list', eng); await p.click('text=Press Here'); ck(await T(p, '#pl-btn') == 'Pick “Press Here”', 'button names it'); await p.click('[data-act=back]'); await p.wait_for_selector('#px'); await p.wait_for_timeout(200); ck(await T(p, '#pk-n') == '6 of 7', 'same line when going back'); await p.click('text=See all'); await p.wait_for_selector('.pr')
    await p.click('[data-act=p-ask]'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await p.click('text=Pick it'); await p.wait_for_selector('text=Waiting for the winner’s'); await p.wait_for_timeout(300); ck(await H(p) == '#/r/r-t' and 'sample_kai won' in await T(p), f'picked from the list {await H(p)}'); await done(c, p, 'host list')
    c, p = await mk(b, contest('r-t', host=ME, host_name=NAME, lines=[]), '#/r/r-t'); ck('Nobody wrote in' in await T(p) and 'You owe no prize' in await T(p), 'nobody wrote'); await done(c, p, 'nobody')


async def winner(b, eng):
    """The winner: first poster, address, not yet, received once and for good, review."""
    c, p = await mk(b, contest('r-t', lines=MINE, pick=0, stage='address'))
    await p.click('.hfoot >> text=Mine'); await p.wait_for_selector('.td'); await p.click('[data-act=back]'); await p.wait_for_selector('#deck')
    ck(await p.evaluate("document.querySelector('#deck article').dataset.round") == 'r-t' and await T(p, '.n') == '1', 'my prize is the first poster, Mine shows 1'); await look(p, '3-front-address', eng)
    await p.evaluate("window.__failPath = 'wallet'"); await p.click('text=Share my wallet address'); await p.wait_for_selector('#toast.show >> text=Couldn’t save'); await p.evaluate("window.__failPath = ''"); await p.click('text=Share my wallet address'); await p.wait_for_selector('text=Waiting for 5 Pi from sample_mira'); ck(await p.locator('.n').count() == 0, 'waiting is not my turn')
    await p.evaluate("() => { const s = JSON.parse(localStorage['duesoon-demo-store']); s['rounds/r-t/sent.json'] = { at: Date.now() }; localStorage['duesoon-demo-store'] = JSON.stringify(s) }"); await p.reload(); await p.wait_for_selector('text=Did 5 Pi arrive from sample_mira?')
    ck(await p.evaluate("document.querySelector('#deck article').dataset.round") == 'r-t', 'first from the first paint after reload'); await p.click('text=Not yet'); await p.wait_for_selector('text=You said 5 Pi hasn’t arrived'); ck(await stage(p, 'r-t') == 'notyet', 'not yet is kept')
    await p.click('text=I got it now'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); ck('Confirm you received 5 Pi?' in await T(p, '.sheet') and 'can’t be undone' in await T(p, '.sheet') and await stage(p, 'r-t') == 'notyet', 'asks once more'); await look(p, '4-got-confirm', eng)
    await p.click('text=Go back'); await p.wait_for_timeout(300); ck(await stage(p, 'r-t') == 'notyet', 'going back changes nothing'); await p.click('text=I got it now'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await p.click('text=Yes, I got it')
    await p.wait_for_selector('.stp >> text=5 Pi received'); ck(await H(p) == '#/r/r-t', 'on the result'); await p.wait_for_timeout(300); await look(p, '5-received', eng); await p.click('#toast >> text=Write a review'); await p.wait_for_selector('[data-star]')
    await form(p, True); await look(p, '6-form-winner', eng)
    for k in ('[data-star="5"]', '[data-seg=paid][data-v=yes]'): await p.click(k)
    await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Review posted'); await p.wait_for_selector('text=Edit your review'); ck(await H(p) == '#/r/r-t/reviews' and '1 of 1' in await T(p), f'review shows {await H(p)}'); await look(p, '6-reviews', eng)
    await p.click('[data-act=back]'); await p.wait_for_selector('.stp'); await p.click('[data-act=back]'); await p.wait_for_selector('#deck'); ck(await p.locator('.front').count() == 0, 'received: no longer first'); await p.click('text=Results'); await p.wait_for_selector('.stp'); ck('Cart Blanche' in await T(p, '.rs'), 'newest prize first in Results'); await done(c, p, 'winner')
    # the host forgot to mark it
    c, p = await mk(b, contest('r-t', lines=MINE, pick=0, stage='sending'), '#/r/r-t'); await p.click('text=It already came'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await p.click('text=Yes, I got it'); await p.wait_for_selector('.stp >> text=5 Pi received'); await done(c, p, 'already came')
    # a late answer never pushes the poster someone looks at
    c, p = await mk(b, contest('r-t', lines=MINE, pick=0, stage='sent')); ck(await p.locator('.front').count() == 0 and await T(p, '.n') == '1', 'came late: only Mine tells'); await done(c, p, 'late')
    c, p = await mk(b, contest('r-t', lines=MINE, pick=0, prize=0), '#/r/r-t'); ck('Picked by sample_mira' in await T(p) and 'For fun, no prize' in await T(p) and not await p.locator('.acts').count(), 'for fun: no prize steps'); await p.click('text=Reviews'); await p.click('text=Write a review'); await p.wait_for_selector('[data-star]'); ck('prizes paid' not in await T(p), 'no prize: not asked about it'); await form(p, False); await p.click('[data-star="4"]'); await p.click('#postrv'); await p.wait_for_selector('#toast.show >> text=Review posted'); await done(c, p, 'fun')


async def others(b, eng):
    """Everyone else: signed out Results, all entries, reporting, hidden things, who may review."""
    c, p = await mk(b, {}, '#/results', user=False); t = await T(p); ck(t.index('Prize received') < t.index('Not received yet') < t.index('Not picked yet') < t.index('For fun'), 'groups in order'); ck(await p.locator('.rs').count() == 3 and 'GDEM' not in t, 'three prizes, no address'); await look(p, '7-results', eng)
    await p.click('.rs >> nth=0'); await p.wait_for_selector('.und'); ck('picked by' in await T(p) and 'received' in await T(p, '.stp'), 'result'); await p.click('text=Other entries'); await p.wait_for_selector('.en'); ck(await p.locator('.en').count() == 3 and 'Picked' in await T(p, '.en >> nth=0'), 'all entries, picked first'); await look(p, '8-all', eng)
    await p.click('.en >> nth=1 >> [data-act=r-report]'); await signin(p); await p.wait_for_selector('text=Report this entry'); await p.wait_for_timeout(300); await look(p, '9-report', eng); ck(await p.get_attribute('#rp-go', 'aria-disabled') == 'true', 'needs a reason'); await p.click('[data-why=spam]'); await p.evaluate("window.__failPath = 'reports'"); await p.click('#rp-go'); await p.wait_for_selector('#toast.show >> text=Couldn’t send the report'); await p.evaluate("window.__failPath = ''"); await p.click('#rp-go'); await p.wait_for_selector('text=Hidden after reports'); ck(await p.locator('.en').count() == 2, 'gone for me at once'); await p.reload(); await signed(p); await p.wait_for_timeout(300); ck(await p.locator('.hd1').count() == 1, 'still gone after reload')
    await p.click('[data-act=back]'); await p.wait_for_selector('.und'); await p.click('text=Reviews'); await p.wait_for_selector('text=No reviews yet.'); ck(await p.locator('text=Write a review').count() == 0, 'did not enter: cannot review'); await done(c, p, 'others')
    c, p = await mk(b, {}, '#/results', q='&rounds=one', user=False); ck('No prize received yet' in await T(p) and 'The host can’t add it' in await T(p), 'first day'); await look(p, '10-results-first', eng); await done(c, p, 'results first')
    c, p = await mk(b, contest('r-t', lines=MADE, pick=1, prize=0), '#/results', q='&rounds=one', user=False); ck(await p.locator('.non').count() == 1 and await p.locator('.mr').count() == 1, 'nothing received but something else'); await done(c, p, 'results none')
    c, p = await mk(b, {}, '#/results', q='&offline=1', user=False); ck('Couldn’t load results' in await T(p), 'results cannot load'); await done(c, p, 'results offline')
    # my line is hidden
    c, p = await mk(b, contest('r-t', lines=MINE, hide=['r-t-e0']), '#/mine'); ck('Hidden' in await T(p), 'Mine says Hidden'); await p.click('.mr'); await p.wait_for_selector('text=Only you can see this'); await look(p, '11-hidden', eng); ck('reported as spam' in await T(p), 'the reason'); await p.click('text=Ask us to check again'); await p.wait_for_selector('text=We’ll take another look'); await p.reload(); await signed(p); await p.wait_for_timeout(300); ck(await p.get_attribute('[data-act=r-appeal]', 'aria-disabled') == 'true', 'asked once'); await done(c, p, 'hidden')
    c, p = await mk(b, contest('r-t', host=ME, host_name=NAME, lines=MADE, hide=['round']), '#/r/r-t'); ck('My contest' in await T(p) and 'Ask us to check again' in await T(p), 'my contest hidden'); await done(c, p, 'hidden contest')
    for days, words in ((-1, 'Being picked'), (-8, 'Waiting for the host to pick')):
        c, p = await mk(b, contest('r-t', lines=MADE, closes=days), '#/r/r-t', user=False); ck(words in await T(p) and '6 ›' in await T(p), words); ck(('Reviews' in await T(p, '.und')) == (days == -8), f'{words}: Reviews row'); ck(await menu_of(p) == ['Share this contest', 'Report this contest', 'Close'], f'{words}: menu {await menu_of(p)}'); await done(c, p, words)
        c, p = await mk(b, contest('r-t', lines=MADE, closes=days), '#/results', q='&rounds=one', user=False); t = await T(p); ck('Not picked yet' in t and 'Being picked' not in t and ('Waiting for the host to pick' in t) == (days == -8) and ('6 entries' in t) == (days == -1), f'{words}: list row {t[-90:]}'); await look(p, f'10-row{days}', eng); await done(c, p, words)
    # Mine: signed out, empty, cannot load
    c, p = await mk(b, {}, '#/mine', user=False); ck('Sign in to see yours' in await T(p), 'signed out'); await look(p, '12-mine-out', eng); await p.click('text=Sign in with Pi'); await p.wait_for_selector('text=Nothing here yet'); await look(p, '13-mine-empty', eng); await done(c, p, 'mine out')
    c, p = await mk(b, {}, '#/mine', q='&offline=1'); ck('Couldn’t load yours' in await T(p), 'mine cannot load'); await done(c, p, 'mine offline')
    # many: 45 lines come in parts
    c, p = await mk(b, contest('r-t', lines=[(f'made-up-{i}', f'sample_{i}', f'Line number {i}') for i in range(45)], pick=40), '#/r/r-t/all', user=False); ck(await p.locator('.en').count() == 30 and 'Line number 40' in await T(p, '.en >> nth=0'), '30 first'); await p.evaluate("document.getElementById('scr').scrollTop = 1e6"); await p.wait_for_function("document.querySelectorAll('.en').length === 45"); await done(c, p, 'many')


Q80 = 'What should we call the little free library outside our old school gate in July?'
KO80 = '비 오는 날 정류장에서 버스를 기다리는 사람들에게 우리 동네 작은 책방이 건네고 싶은 따뜻한 인사 한 줄을 지어 주세요 짧아도 좋고 길어도 돼요'
# The element that shows the question, and whether any of it is out of sight.
SEEN = """q => { const e = [...document.querySelectorAll('.pg .sm *, .pg .c2')].filter(e => !e.children.length && e.textContent === q).find(e => { const r = e.getBoundingClientRect(); return r.width && r.left >= 0 && r.right <= innerWidth + 1 }); if (!e) return null;
const t = e.closest('.pq') || e, a = getComputedStyle(t, '::after'), r = t.getBoundingClientRect(), up = a.content === 'none' ? 0 : -parseFloat(a.top), hit = y => !!document.elementFromPoint(r.left + r.width / 2, y)?.closest('.pq');
return { cut: e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1, role: t.getAttribute('role'), tab: t.tabIndex, x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height + 2 * up, top: hit(r.top - up + 1), low: hit(r.bottom + up - 1) } }"""
WHOLE = "() => { const h = document.querySelector('.sheet h2'); return [h.textContent, h.scrollHeight <= h.clientHeight + 1 && h.scrollWidth <= h.clientWidth] }"


def whole(w, h, theme):
    """A question cut at the top of a card opens in full by a tap or the keyboard; one that fits stays plain. Sheets show their title whole."""
    async def run(b, eng):
        mine = [(ME, NAME, 'Cart Blanche')] + MADE[:3]; host = dict(host=ME, host_name=NAME)
        at = [('mine', '#/mine', None), ('front', '#/', None), ('winner', '', dict(lines=mine, pick=0, stage='sending')), ('received', '', dict(lines=mine, pick=0, stage='received')), ('host', '', dict(lines=MADE, pick=0, stage='sending', **host)), ('pick', '', dict(lines=MADE, **host)),
              ('picklist', '#/r/r-pick/all', None), ('hidden', '', dict(lines=mine, hide=['r-hidden-e0'])), ('nobody', '', host), ('fun', '', dict(lines=MADE, pick=0, prize=0))]
        for q in (Q80, KO80, 'Name it'):
            files = {}
            for name, _, kw in at:
                if kw is not None: files.update(contest(f'r-{name}', prompt=q, details='Two words are best.', **kw))
            c, p = await mk(b, files, '#/mine', w, h, theme); lang = {Q80: 'en', KO80: 'ko'}.get(q, 'short')
            for name, to, _ in at:
                tag = f'{eng} {w} {theme} {name} {lang}'; await p.evaluate('h => { location.hash = h }', to or f'#/r/r-{name}')
                await p.wait_for_function(f'q => location.hash && ({SEEN})(q)', arg=q); await p.wait_for_timeout(150); m = await p.evaluate(SEEN, q)
                if '--print' in sys.argv: print(tag, 'cut' if m['cut'] else 'fits', m['role'], round(m['h']))
                await p.mouse.click(m['x'], m['y']); await p.wait_for_timeout(120); n = await p.locator('.sheet.open').count()
                if q == 'Name it': ck(not m['cut'], f'{tag}: fits')
                if not m['cut']: ck(n == 0 and m['role'] is None and m['tab'] == -1, f'{tag}: fits, stays plain'); await look(p, f'q-{name}-{lang}', eng); continue
                ck(n == 1 and m['role'] == 'button' and m['h'] >= 44 and m['top'] and m['low'], f'{tag}: opens by a tap {m} {n}')
                if not n: continue
                ck(await p.evaluate(WHOLE) == ['The whole question', True] and await T(p, '.sheet .scrolls') == q, f'{tag}: all of it'); await look(p, f'q-{name}-{lang}', eng)
                await p.keyboard.press('Escape'); await p.wait_for_timeout(120); ck(await p.evaluate("!!document.activeElement.closest('.pq')"), f'{tag}: the keyboard is back where it was')
                for key in ('Enter', ' '):
                    await p.keyboard.press(key); await p.wait_for_timeout(120); ck(await p.locator('.sheet.open').count() == 1, f'{tag}: opens by {key!r}'); await p.keyboard.press('Escape'); await p.wait_for_timeout(120)
                await p.wait_for_selector('.sheet', state='detached')
            for act in ('r-menu', 'r-details', 'r-more'):
                if act == 'r-more': await done(c, p, f'whole {lang}'); c, p = await mk(b, contest('r-t', prompt=q, closes=2), '#/r/r-t', w, h, theme)
                else: await p.evaluate("location.hash = '#/r/r-received'")
                await p.click(f'.pg [data-act={"r-more" if act == "r-more" else "r-menu"}]'); await p.wait_for_selector('.sheet.open')
                if act == 'r-details': await p.click('.sheet [data-act=r-details]')
                await look(p, f'q-{act}-{lang}', eng); ck(await p.evaluate(WHOLE) == [q, True], f'{eng} {w} {theme} {act} {lang}: title whole'); await p.keyboard.press('Escape'); await p.wait_for_selector('.sheet', state='detached')
            await done(c, p, f'whole {lang}')
    return run


LONG80 = {'ko': KO80[:80], 'nospace': '가나다라마바사아자차' * 8, 'zh': '为我们学校门口的小图书馆起一个名字吧' * 4 + '谢谢大家', 'en': Q80, 'wide': 'W' * 80, 'short': 'Name my coffee cart'}
# Every poster with its size, how far its last thing (the button) is past the inner edge, and whether it is cut.
FITS = """() => [...document.querySelectorAll('article.po')].map(a => { const h = a.querySelector('.q'), t = h.querySelector('.qt') || h, r = a.getBoundingClientRect(), z = a.lastElementChild;
return { id: a.dataset.round, f: parseFloat(getComputedStyle(h).fontSize), out: Math.round(z.getBoundingClientRect().bottom - r.bottom + parseFloat(getComputedStyle(a).paddingBottom)), end: z.textContent, tag: h.tagName, role: t.getAttribute('role'), hidden: t.scrollHeight > t.clientHeight + parseFloat(getComputedStyle(h).fontSize) / 2, cut: h.classList.contains('cut'), wide: t.scrollWidth - t.clientWidth } })"""


LONG_SIZES = ((320, 640), (320, 568), (320, 540), (360, 640), (360, 740), (390, 664), (390, 844), (520, 736))


async def long(b, eng, w, h):
    """However long the question of an open contest is, the button stays on the poster; what is cut opens in full."""
    files, more = {}, 'The stop is in front of the school gate and three hundred people pass it every day, most of them on the way home.'
    for i, (k, q) in enumerate(LONG80.items()):
        for who, kw in (('guest', {}), ('host', dict(host=ME, host_name=NAME))):
            for d in ('', more): files.update(contest(f'r-{k}-{who}{"-d" if d else ""}', prompt=q, details=d, closes=2 + i / 10, **kw))
        files.update(contest(f'r-{k}-shut', prompt=q, closes=-1, lines=MADE))
    theme = 'light' if w == 360 else 'dark'; c, p = await mk(b, files, '', w, h, theme); at = f'{eng} {w}x{h}'; await look(p, 'long-home', eng); cuts = 0
    for where in ['home'] + [f'r-{k}-{x}' for k in LONG80 for x in ('guest', 'guest-d', 'host', 'shut')]:
        if where != 'home': await p.evaluate('h => { location.hash = h }', f'#/r/{where}'); await p.wait_for_selector(f'.solo [data-round={where}]'); await p.wait_for_timeout(60)
        all_ = await p.evaluate(FITS); ck(len(all_) == (len(LONG80) * 4 + 4 if where == 'home' else 1), f'{at} {where}: posters {len(all_)}')
        for m in all_:
            tag = f'{at} {where} {m["id"]}'
            if '--print' in sys.argv: print(tag, m['f'], m['out'], 'cut' if m['cut'] else 'whole')
            ck(m['out'] <= 0 and m['wide'] <= 1 and m['f'] >= 22, f'{tag}: inside {m}'); ck(m['hidden'] == m['cut'] == (m['role'] == 'button') and m['tag'] == 'H2', f'{tag}: pressed only when cut {m}')
            ck(not m['cut'] or m['f'] == 22, f'{tag}: 22 before it is cut {m}')
        for m in all_:
            if where == 'home' and not (m['cut'] or m['id'] == 'r-short-guest'): continue
            tag = f'{at} {where} {m["id"]}'; q = LONG80[m['id'].split('-')[1]]; spot = f'[data-round={m["id"]}] h2'
            if where == 'home': await p.evaluate("id => { const d = document.getElementById('deck'); d.scrollTop = document.querySelector(`[data-round=${id}]`).offsetTop - d.offsetTop }", m['id']); await p.wait_for_timeout(350)
            box = await p.locator(spot).bounding_box(); await p.touchscreen.tap(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); await p.wait_for_timeout(80); n = await p.locator('.sheet.open').count()
            ck(n == m['cut'], f'{tag}: a tap opens it only when cut')
            if not m['cut'] or not n: continue
            cuts += 1; ck(await p.evaluate(WHOLE) == ['The whole question', True] and await T(p, '.sheet .scrolls') == q, f'{tag}: all of it')
            if cuts == 1: await look(p, 'long-whole', eng)
            await p.keyboard.press('Escape'); await p.wait_for_timeout(80)
            for key in ('Enter', ' '):
                ck(await p.evaluate("document.activeElement.matches('.qt')"), f'{tag}: focus is on the question')
                if cuts == 1 and key == 'Enter': await look(p, 'long-focus', eng)
                await p.keyboard.press(key); await p.wait_for_timeout(80); ck(await p.locator('.sheet.open').count() == 1, f'{tag}: opens by {key!r}'); await p.keyboard.press('Escape'); await p.wait_for_timeout(80)
            await p.wait_for_selector('.sheet', state='detached')
    if '--print' in sys.argv: print(at, 'opened', cuts)
    await done(c, p, at)


async def flow(b, eng):
    """In the demo, one person can go all the way: open, skip, pick, sent, received; and write, skip, win, got it, review."""
    c, p = await mk(b, {}, '#/new', user=False); await p.fill('#np-prompt', 'Name our reading group'); await p.click('#np-pay'); await signin(p); await p.wait_for_selector('#toast.show >> text=Your contest is open.'); await p.wait_for_timeout(400)
    await p.click('text=Skip to when yours closes'); await p.wait_for_selector('#px'); ck(await T(p, '#pk-n') == '1 of 4', f'made-up lines to pick from {await T(p, "#pk-n")}'); await look(p, '14-pick', eng)
    await p.click('[data-act=p-ask]'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await p.click('text=Pick it'); await p.click('text=I sent 1 Pi', timeout=15000 * SLOW); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await p.click('text=Yes, I sent it'); await p.wait_for_selector('.stp >> text=1 Pi received', timeout=15000 * SLOW); await done(c, p, 'flow host')
    c, p = await mk(b, {}, user=False); await p.click('[data-round=r-sample-cart] [data-act=r-write]'); await p.fill('#line', 'Cart Blanche'); await p.click('#ln-go'); await signin(p); await p.wait_for_selector('#toast.show >> text=Submitted'); await p.wait_for_timeout(400)
    await p.click('text=Skip to when yours closes'); await p.click('text=Share my wallet address'); await p.click('text=I got my 5 Pi', timeout=15000 * SLOW); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await p.click('text=Yes, I got it'); await p.wait_for_selector('.stp >> text=5 Pi received'); await p.reload(); await p.wait_for_selector('.stp >> text=5 Pi received'); await done(c, p, 'flow winner')


async def looks(b, eng, size):
    """Longest words, longest names, biggest prize, at every size."""
    w, h = size; gate = asyncio.Semaphore(4)

    async def one(theme, name, text):
        async with gate:
            big = dict(prompt=LONG_Q if name != 'short' else 'Name my coffee cart', prize=1000 if name != 'short' else 5, host_name='sample_longusername')
            mine = [(ME, NAME, text)] + MADE[:3]; other = [('made-up-1', 'sample_longusername', text)] + MADE[1:4]
            for st in ('address', 'sending', 'sent', 'notyet', 'received'):
                c, p = await mk(b, contest('r-t', lines=mine, pick=0, stage=st, **big), '#/mine', w, h, theme); await look(p, f'mine-{st}-{name}', eng)
                await p.click('[data-act=back]'); await p.wait_for_selector('.deck, .solo')
                if st != 'received': ck(await p.locator('.front').count() == 1, 'front'); await look(p, f'front-{st}-{name}', eng)
                await p.goto(f'{BASE}?demo=1&slow=30&theme={theme}#/r/r-t'); await p.wait_for_selector('.won'); await look(p, f'winner-{st}-{name}', eng); await P.done(c, p, f'winner {st}')
                c, p = await mk(b, contest('r-t', lines=other, pick=0, stage=st, **{**big, 'host': ME}), '#/r/r-t', w, h, theme); await look(p, f'host-{st}-{name}', eng); await P.done(c, p, f'host {st}')
            c, p = await mk(b, contest('r-t', lines=other, pick=0, stage='sent', **big), '#/r/r-t', w, h, theme, user=False); await look(p, f'result-{name}', eng); await p.goto(f'{BASE}?demo=1&slow=30&theme={theme}#/results'); await p.wait_for_selector('.scr'); await look(p, f'results-{name}', eng); await p.goto(f'{BASE}?demo=1&slow=30&theme={theme}#/r/r-t/all'); await p.wait_for_selector('.scr'); await look(p, f'all-{name}', eng); await P.done(c, p, 'result')
            c, p = await mk(b, contest('r-t', lines=other + MADE[4:] + [('made-up-8', 'sample_longusername', text), ('made-up-9', 'sample_mia', 'Grounds')], **{**big, 'host': ME}), '#/r/r-t', w, h, theme); await look(p, f'pick-{name}', eng); await p.click('text=See all'); await p.wait_for_selector('.pr'); await look(p, f'picklist-{name}', eng); await p.click('[data-act=p-ask]'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await look(p, f'confirm-{name}', eng); await P.done(c, p, 'pick')
            c, p = await mk(b, contest('r-t', lines=mine, hide=['r-t-e0'], **big), '#/r/r-t', w, h, theme); await look(p, f'hidden-{name}', eng); await P.done(c, p, 'hidden')
            if name != 'short': return # the rest once for each theme
            c, p = await mk(b, contest('r-t', lines=MADE, prompt=LONG_Q, prize=1000), '#/r/r-t', w, h, theme, user=False); await look(p, 'waiting', eng); await p.click('[data-act=r-menu]'); await p.wait_for_selector('.sheet.open'); await p.wait_for_timeout(250); await look(p, 'menu', eng); await P.done(c, p, 'waiting')
            c, p = await mk(b, contest('r-t', host=ME, prompt=LONG_Q), '#/r/r-t', w, h, theme); await look(p, 'nobody', eng); await P.done(c, p, 'nobody')
            c, p = await mk(b, contest('r-t', lines=MADE, pick=3, prize=0, prompt=LONG_Q), '#/r/r-t', w, h, theme, user=False); await look(p, 'fun', eng); await P.done(c, p, 'fun')
    await asyncio.gather(*(one(t, *x) for t in ('dark', 'light') for x in (('140', LONG), ('ko', KO[:140]), ('word', (WORD * 3)[:140]), ('short', 'Cart Blanche'))))


if __name__ == '__main__':
    asyncio.run(P.main({'host': host, 'winner': winner, 'others': others, 'reviews': reviews, **{f'long{w}x{h}': (lambda b, eng, w=w, h=h: long(b, eng, w, h)) for w, h in LONG_SIZES}, **{f'whole{w}{t}': whole(w, h, t) for w, h in ((390, 844), (320, 640)) for t in ('dark', 'light')}, 'flow': flow, 'looks': looks}))
