"""The measurement in CesiumJS (#102): each format alone in viewer/index.html?measure=<format>. Prints one JSON line per run.
Not yet used by npm run metrics: for now it is compared with bench/viewer.py.

The line is simulated here, for the point cloud files only (demo-*, tiles-*): the page's requests for them are answered from disk after
the round trip and their turn on one shared link of the given rate, as many at a time as asked (like HTTP/2; the test server speaks HTTP/1.0,
where Chrome keeps 6 connections, which would hold back the formats that send many requests). CesiumJS, its workers and the page are not slowed.

usage: python bench/cesium.py [--net 5,100 100,20] [--runs 1] [--out file.jsonl]
"""
import argparse, asyncio, json, os, re, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test'))
from playwright.async_api import async_playwright
from browser import serve, WINDOWS_CHROME, PUBLIC

KEYS = ['srp', 'tiles', 'copc']
DATA = re.compile(r'/viewer/((?:demo-[\w-]+|tiles-[\w-]+)\.(?:bin|json))$|127\.0\.0\.1:\d+/((?:demo-[\w-]+|tiles-[\w-]+)\.(?:bin|json))$')


class Line:
    def __init__(self, mbps, rtt):
        self.rate, self.rtt, self.free, self.now, self.most = mbps * 1e6 / 8, rtt / 1e3, 0.0, 0, 0

    async def answer(self, route):
        m = DATA.search(route.request.url.split('?')[0])
        path = os.path.join(PUBLIC, m[1] or m[2])
        r = re.match(r'bytes=(\d+)-(\d+)', route.request.headers.get('range') or '')
        with open(path, 'rb') as f:
            if r:
                n = os.path.getsize(path)
                a, b = int(r[1]), min(int(r[2]), n - 1)
                f.seek(a)
                body, status, head = f.read(b - a + 1), 206, {'Content-Range': f'bytes {a}-{b}/{n}'}
            else:
                body, status, head = f.read(), 200, {}
        self.now += 1
        self.most = max(self.most, self.now)
        t = time.monotonic()
        begin = max(t + self.rtt / 2, self.free)  # the request reaches the server, then waits for the link
        self.free = begin + len(body) / self.rate
        await asyncio.sleep(self.free + self.rtt / 2 - t)
        self.now -= 1
        await route.fulfill(status=status, body=body, headers={**head, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'Content-Type': 'application/octet-stream'})


async def one(p, url, key, mbps, rtt, limit=600):
    path = os.environ.get('CHROME') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
    browser = await p.chromium.launch(executable_path=path, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    try:
        page = await browser.new_page(viewport={'width': 900, 'height': 700})
        errors, line = [], Line(mbps, rtt)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text[:200]) if m.type == 'error' else None)
        await page.route(DATA, line.answer)
        await page.goto(f'{url}?measure={key}', timeout=120000)
        t = time.monotonic()
        while not await page.evaluate('!!window.__result'):  # stop at the first error instead of waiting out the limit
            if errors or time.monotonic() - t > limit:
                return {'key': key, 'net': f'{mbps:g},{rtt:g}', 'error': errors[0] if errors else 'no result'}
            await asyncio.sleep(1)
        r = await page.evaluate('window.__result')
        return {'key': key, 'net': f'{mbps:g},{rtt:g}', **r, 'parallel': line.most}
    finally:
        await browser.close()


async def main(a):
    if not os.path.isfile(os.path.join(PUBLIC, 'cesium', 'vendor', 'cesium', 'Cesium.js')):
        sys.exit('viewer/cesium/vendor/ is missing: run npm run build:cesium first')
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
