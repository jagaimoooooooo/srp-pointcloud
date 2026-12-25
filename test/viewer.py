"""The demo in a real browser: all three formats load completely, a click shows the attributes. usage: python3 test/viewer.py"""
import asyncio, sys
from playwright.async_api import async_playwright
from browser import open_demo, serve


async def main():
    errors, bad = [], []
    async with async_playwright() as p:
        for ranged in (True, False):
            browser, page = await open_demo(p, serve(ranged=ranged), 1280, 800, errors)
            await page.select_option('#preset', 'light')
            await page.wait_for_timeout(600)
            await page.evaluate("fly(false);cam.dist=430;cam.pitch=.65;cam.yaw=-.8;cam.x=cam.y=0")
            await page.wait_for_timeout(9000)
            state = await page.evaluate("Object.fromEntries(Object.keys(eng).map(k=>[k,{shown:eng[k].shown,want:eng[k].want,MB:+(eng[k].bytes/1e6).toFixed(2),requests:eng[k].reqs}]))")
            box = await page.evaluate("(()=>{const r=document.getElementById('v-srp').getBoundingClientRect();return[r.left+r.width*.5,r.top+r.height*.45]})()")
            await page.mouse.click(*box)
            await page.wait_for_timeout(6000)
            info = (await page.inner_text('#info')).replace('\n', ' ')
            print('range requests' if ranged else 'simulated line', state, info, sep='\n  ')
            bad += [k for k, v in state.items() if not v['shown'] or v['shown'] < v['want']]
            if 'GPS' not in info:
                bad.append('click')
            await browser.close()
    print('errors:', errors or 'none', '| not complete:', bad or 'none')
    return 1 if errors or bad else 0


sys.exit(asyncio.run(main()))
