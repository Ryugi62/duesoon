"""Make the three 1280x720 store previews from real app screens (demo mode).

Usage: python3 scripts/previews.py BASE_URL [--only 2]
The reviews in preview 2 are made up, so they sit on a made-up contest (tests/sample.py), never on a real one.
Layout follows the designer's 미리보기.html: logo 72, headline 64, one line 24, phone frame with the real app.
"""
import asyncio, sys, base64
from pathlib import Path
from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'tests'))
from sample import SAMPLE, add_contests

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8817/'
ONLY = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else ''
OUT = Path(__file__).resolve().parent.parent / 'public'
SLIDES = [
    ('Never miss<br>a deadline.', 'Hackathons and grants worldwide, soonest first. Save, get reminded, read reviews from verified Pioneers.'),
    ('Reviews from<br>real people.', 'Reviews only from verified Pioneers. One each, after the contest closes. See if prizes were paid on time.'),
    ('Hosts post<br>in seconds.', 'Add your hackathon or grant and pay 1 Pi. It shows in the list right away, marked Listed by host.'),
]


async def grab(pg, url, prep=None):
    await pg.goto(url)
    await pg.wait_for_selector('.top')
    if prep:
        await prep(pg)
    await pg.wait_for_timeout(500)
    return await pg.screenshot()


async def main():
    logo = base64.b64encode((OUT / 'logo.svg').read_bytes()).decode()
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, color_scheme='dark')
        await add_contests(ctx, SAMPLE)
        pg = await ctx.new_page()
        q = f'{BASE}?demo=1&theme=dark&user=pioneer_kim'
        await pg.goto(q); await pg.evaluate('localStorage.clear()'); await pg.goto(q)

        async def signin(pg):
            await pg.click('.top [data-act=signin]'); await pg.click('[data-act=do-signin]'); await pg.wait_for_selector('.av')
            for i in (0, 2):
                await pg.locator('.row [data-act=save]').nth(i).click()
        s1 = await grab(pg, q, signin)
        # a closed contest with two reviews from two demo accounts
        cid = SAMPLE['id']
        for user, stars, paid, text in [('pioneer_kim', 5, 'yes', 'Judges replied on Discord within a day. Prize arrived 3 weeks after results.'), ('ana_builds', 4, 'na', 'Clear rules and a fair timeline. Mentors were around on weekends.')]:
            u = f'{BASE}?demo=1&theme=dark&user={user}#/review/{cid}'
            await pg.goto(u); await pg.wait_for_selector('.top')
            if await pg.locator('.top [data-act=signin]').count():
                await pg.click('.top [data-act=signin]'); await pg.click('[data-act=do-signin]'); await pg.wait_for_selector('.av')
                await pg.goto(u); await pg.wait_for_timeout(300)
            await pg.wait_for_selector('[data-star]')
            await pg.click(f'[data-star="{stars}"]'); await pg.click(f'[data-seg=paid][data-v={paid}]'); await pg.click('[data-seg=replied][data-v=yes]')
            await pg.fill('#rt', text); await pg.click('#postrv'); await pg.wait_for_selector('.rv')
        s2 = await grab(pg, f'{BASE}?demo=1&theme=dark&user=pioneer_kim#/c/{cid}')

        async def fill(pg):
            await pg.wait_for_selector('#f-title')
            await pg.fill('#f-title', 'Open Source Grants — Winter round'); await pg.fill('#f-url', 'https://example.org/grants')
            await pg.fill('#f-deadline', '2027-01-18T23:59'); await pg.click('[data-kind=grant]'); await pg.fill('#f-prize', 'Up to $10,000')
            await pg.evaluate('document.activeElement.blur()')
        s3 = await grab(pg, f'{BASE}?demo=1&theme=dark&user=pioneer_kim#/post', fill)
        await pg.evaluate('localStorage.clear()')

        sp = await b.new_page(viewport={'width': 1280, 'height': 720})
        for k, (shot, (head, line)) in enumerate(zip([s1, s2, s3], SLIDES), 1):
            if ONLY and str(k) != ONLY:
                continue
            img = base64.b64encode(shot).decode()
            html = f'''<!doctype html><meta charset="utf-8"><style>
*{{margin:0;box-sizing:border-box}}body{{width:1280px;height:720px;background:#000;color:#f5f5f7;font-family:Inter,-apple-system,system-ui,sans-serif;display:flex;align-items:center;padding:0 96px;gap:72px;overflow:hidden}}
.l{{flex:1}}.l img{{width:72px;height:72px;border-radius:16px}}h1{{font-size:64px;line-height:1.05;letter-spacing:-.03em;margin:28px 0 20px}}p{{font-size:24px;color:#a1a1aa;line-height:1.4}}
.f{{width:332px;height:676px;flex:none;border-radius:40px;overflow:hidden;border:9px solid #1a1a1d}}.f img{{width:100%;height:100%;display:block}}
</style><div class="l"><img src="data:image/svg+xml;base64,{logo}"><h1>{head}</h1><p>{line}</p></div><div class="f"><img src="data:image/png;base64,{img}"></div>'''
            await sp.set_content(html)
            await sp.wait_for_timeout(200)
            await sp.screenshot(path=str(OUT / f'preview-{k}.png'))
            print('preview', k)
        await b.close()

asyncio.run(main())
