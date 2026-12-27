"""The measurement in CesiumJS (#102): each format alone in viewer/index.html?measure=<format>, on lines simulated by Chrome (latency per request,
download rate), with the cache off. Prints one JSON line per run. Not yet used by npm run metrics: for now it is compared with bench/viewer.py.

usage: python bench/cesium.py [--net 5,100 100,20] [--runs 1] [--out file.jsonl]
"""
import argparse, asyncio, json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test'))
from playwright.async_api import async_playwright
from browser import serve, WINDOWS_CHROME, PUBLIC

KEYS = ['srp', 'tiles', 'copc']


async def one(p, url, key, mbps, rtt):
    path = os.environ.get('CHROME') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
    browser = await p.chromium.launch(executable_path=path, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    try:
        page = await browser.new_page(viewport={'width': 900, 'height': 700})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        cdp = await page.context.new_cdp_session(page)
        await cdp.send('Network.enable')
        await cdp.send('Network.setCacheDisabled', {'cacheDisabled': True})
        rate = mbps * 1e6 / 8
        await cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': rtt, 'downloadThroughput': rate, 'uploadThroughput': rate})
        await page.goto(f'{url}?measure={key}')
        await page.wait_for_function('window.__result', timeout=900000)
        r = await page.evaluate('window.__result')
        return {'key': key, 'net': f'{mbps},{rtt}', **r, **({'errors': errors[:3]} if errors else {})}
    finally:
        await browser.close()


async def main(a):
    url = serve(PUBLIC).rsplit('/', 1)[0] + '/index.html'
    out = open(a.out, 'a', encoding='utf-8') if a.out else None
    async with async_playwright() as p:
        for net in a.net:
            mbps, rtt = map(float, net.split(','))
            for _ in range(a.runs):
                for key in KEYS:
                    r = await one(p, url, key, mbps, rtt)
                    line = json.dumps(r, ensure_ascii=False)
                    print(line, flush=True)
                    if out:
                        out.write(line + '\n')


q = argparse.ArgumentParser()
q.add_argument('--net', nargs='+', default=['5,100'], help='Mbps,round trip ms')
q.add_argument('--runs', type=int, default=1)
q.add_argument('--out')
asyncio.run(main(q.parse_args()))
