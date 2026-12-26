"""Runs the measurement of the site ("1形式ずつ計測する") on simulated lines and prints one JSON line per run.

usage: python3 bench/viewer.py [--net 5,100 100,20 1000,5] [--tiles meshopt|plain] [--site dir] [--out file.jsonl]
net = Mbps,round trip in ms. One run takes about a minute. full: seconds until all detail is there, base: until the whole view is
covered, mb: traffic, ms: seconds of decoding, mem: MB, req: requests, fps: drawing without a GPU.
"""
import argparse, asyncio, json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test'))
from playwright.async_api import async_playwright
from browser import PUBLIC, open_demo, serve


async def main(a):
    async with async_playwright() as p:
        for net in a.net:
            errors = []
            browser, page = await open_demo(p, serve(a.site, ranged=False) + '?compare' + a.query.replace('?', '&', 1), 900, 700, errors)
            if a.cpu > 1:  # slower main thread: 4 = a quarter. Not the Workers that decode (tried: Emulation.setCPUThrottlingRate sent to them had no effect, 2026-12-26)
                await (await page.context.new_cdp_session(page)).send('Emulation.setCPUThrottlingRate', {'rate': a.cpu})
            if not await page.evaluate("v=>[...document.getElementById('net').options].some(o=>o.value===v)", net):
                sys.exit(f'the page has no line "{net}"')
            await page.evaluate("document.querySelector('#stage').style.height='200px'")
            await page.select_option('#preset', 'light')
            if a.copies:
                await page.select_option('#copies', a.copies)
            await page.select_option('#tmode', a.tiles)
            await page.wait_for_timeout(2500)
            await page.select_option('#net', net)
            await page.wait_for_timeout(800)
            await page.evaluate("fly(false);document.getElementById('run').click()")
            await page.wait_for_function('window.lastResult', timeout=600000)
            r = await page.evaluate('window.lastResult')
            line = json.dumps({'net': net, **({'cpu': a.cpu} if a.cpu > 1 else {}), 'tiles_content': a.tiles, 'copies': int(await page.input_value('#copies')),**({'query': a.query} if a.query else {}), 'results': {k: {q: round(x, 3) for q, x in v.items()} for k, v in r.items()}, **({'errors': errors} if errors else {})})
            print(line, flush=True)
            if a.out:
                with open(a.out, 'a') as f:
                    f.write(line + '\n')
            await browser.close()


q = argparse.ArgumentParser()
q.add_argument('--net', nargs='+', default=['5,100', '100,20', '1000,5'])
q.add_argument('--tiles', default='meshopt', choices=['meshopt', 'plain'])
q.add_argument('--copies', default='1', help='blocks side by side, 1 9 25 ...; default 1: the Shizuoka tile alone, 763万点')
q.add_argument('--site', default=PUBLIC)
q.add_argument('--query', default='', help='added to the page URL after ?compare, e.g. ?fine=whole')
q.add_argument('--cpu', type=float, default=1, help='slow the main thread down by this factor, e.g. 4. The decoding Workers keep full speed')
q.add_argument('--out')
asyncio.run(main(q.parse_args()))
