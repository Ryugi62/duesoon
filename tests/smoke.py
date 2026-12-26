import sys, asyncio
from playwright.async_api import async_playwright
B='http://localhost:8817/'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        pg=await b.new_page(viewport={'width':390,'height':844})
        errs=[]
        pg.on('pageerror',lambda e: errs.append(str(e)))
        pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.goto(B+'?demo=1'); await pg.wait_for_timeout(800)
        await pg.screenshot(path='tests/shots/s1.png')
        print('rows',await pg.locator('.row').count(), errs)
        await b.close()
asyncio.run(main())
