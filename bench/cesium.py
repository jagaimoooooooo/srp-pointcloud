"""The measurement in CesiumJS (#102): each format alone in viewer/compare.html?measure=<format>. Prints one JSON line per run.
npm run metrics (bench/run.mjs) measures the viewer with this since 2026-12-28; bench/viewer.py measured the WebGL viewer before.

The site is served over HTTP/2 (bench/h2.mjs), as by a real host: many requests share one connection, and bytes arrive as they come. The line is
Chrome's emulation (a delay per request, one shared rate). The page is loaded once without it, so CesiumJS and the page come from the cache;
the point cloud files are sent with no-store and go over the line every time.

Drawn with the GPU of this PC by default: on the CPU (SwiftShader) Cesium stays near 12 fps, and drawing, not the line, decides the times.

usage: python bench/cesium.py [--net 5,100 100,20] [--runs 1] [--keys srp srp-rough tiles copc] [--cpu-draw] [--out file.jsonl]
"""
import argparse, asyncio, json, os, re, subprocess, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test'))
from playwright.async_api import async_playwright
from browser import WINDOWS_CHROME, PUBLIC

KEYS = ['srp', 'srp-exact', 'tiles', 'copc']  # srp: as it is meant to be read (rough places, exact in the finest step); srp-exact: exact everywhere (?exact=1)
HERE = os.path.dirname(os.path.abspath(__file__))


async def one(p, url, spki, key, mbps, rtt, limit=600, gpu=False, query='', cpu=1):
    path = os.environ.get('CHROME') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
    angle = ['--use-angle=d3d11' if os.name == 'nt' else '--use-angle=default', '--enable-gpu'] if gpu else ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']  # --gpu: the real GPU; else drawing on the CPU, as in CI
    browser = await p.chromium.launch(executable_path=path, args=[*angle, '--ignore-gpu-blocklist', f'--ignore-certificate-errors-spki-list={spki}'])
    try:
        page = await browser.new_page(viewport={'width': 900, 'height': 700})
        await page.goto(url, wait_until='load', timeout=120000)  # CesiumJS and the page into the cache
        await page.wait_for_timeout(1500)
        # a page from before #103 has no ?measure=: it would never give a result, and each format would wait out the limit
        if not await page.evaluate("document.documentElement.innerHTML.includes('measure.mjs')"):
            return {'key': key, 'net': f'{mbps:g},{rtt:g}', 'error': 'this page has no ?measure= (before #103): it cannot be measured in CesiumJS'}
        # what draws: asked for the GPU, Chrome may still fall back to SwiftShader (no GPU, a VM), and the times would then be those of the CPU
        renderer = await page.evaluate("(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g && g.getExtension('WEBGL_debug_renderer_info'); return g ? String(e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) : 'no WebGL2'; })()")
        if gpu and re.search(r'swiftshader|llvmpipe|software|no WebGL2', renderer, re.I):
            return {'key': key, 'net': f'{mbps:g},{rtt:g}', 'renderer': renderer, 'error': f'asked for the GPU, but drawing on {renderer} (--cpu-draw to measure on the CPU)'}
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text[:200]) if m.type == 'error' else None)
        cdp = await page.context.new_cdp_session(page)
        await cdp.send('Network.enable')
        other, sent = {}, [0]  # bytes over the line besides the point cloud: CesiumJS and the page should come from the cache
        cdp.on('Network.responseReceived', lambda e: None if re.search(r'/(demo|tiles)-', e['response']['url']) else other.__setitem__(e['requestId'], 1))
        cdp.on('Network.loadingFinished', lambda e: sent.__setitem__(0, sent[0] + e['encodedDataLength']) if e['requestId'] in other else None)
        rate = mbps * 1e6 / 8
        await cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': rtt, 'downloadThroughput': rate, 'uploadThroughput': rate})
        if cpu > 1:  # the main thread only, as bench/viewer.py did: the decoding Workers keep full speed
            await cdp.send('Emulation.setCPUThrottlingRate', {'rate': cpu})
        await page.goto(f'{url}?measure={key.split("-")[0]}{"&exact=1" if key == "srp-exact" else ""}{query}', timeout=120000)
        t = time.monotonic()
        while not await page.evaluate('!!window.__result'):  # stop at the first error instead of waiting out the limit
            if errors or time.monotonic() - t > limit:
                return {'key': key, 'net': f'{mbps:g},{rtt:g}', 'error': errors[0] if errors else 'no result'}
            await asyncio.sleep(1)
        r = await page.evaluate('window.__result')
        if r.get('failed'):  # a tile that failed counts as the limit: the line must not pass for a normal one
            r['error'] = f"{r['failed']} tiles failed"
        return {'key': key, 'net': f'{mbps:g},{rtt:g}', 'gpu': gpu, 'renderer': renderer, 'cpu': cpu, 'query': query, **r, 'other_mb': sent[0] / 1e6}
    finally:
        await browser.close()


async def main(a):
    if not os.path.isfile(os.path.join(a.site, 'cesium', 'vendor', 'cesium', 'Cesium.js')):
        sys.exit(f'{a.site}/cesium/vendor/ is missing: run npm run build:cesium first')
    server = subprocess.Popen(['node', os.path.join(HERE, 'h2.mjs'), a.site], stdout=subprocess.PIPE, text=True)
    try:
        url = f'https://127.0.0.1:{server.stdout.readline().strip()}/{"compare.html" if os.path.isfile(os.path.join(a.site, "compare.html")) else "index.html"}'  # the comparison was the entry itself before #210
        spki = server.stdout.readline().strip()
        out = open(a.out, 'a', encoding='utf-8') if a.out else None
        async with async_playwright() as p:
            for net in a.net:
                mbps, rtt = map(float, net.split(','))
                for _ in range(a.runs):
                    for key in a.keys:
                        line = json.dumps(await one(p, url, spki, key, mbps, rtt, gpu=a.gpu, query=a.query, cpu=a.cpu), ensure_ascii=False)
                        print(line, flush=True)
                        if out:
                            out.write(line + '\n')
    finally:
        server.terminate()


q = argparse.ArgumentParser()
q.add_argument('--net', nargs='+', default=['5,100'], help='Mbps,round trip ms')
q.add_argument('--runs', type=int, default=1)
q.add_argument('--keys', nargs='+', default=KEYS, choices=KEYS)
q.add_argument('--cpu-draw', dest='gpu', action='store_false', help='draw with SwiftShader on the CPU, as in CI (default: the GPU of this PC)')
q.add_argument('--query', default='', help='added to the page URL')
q.add_argument('--cpu', type=float, default=1, help='slow the main thread down by this factor, e.g. 4')
q.add_argument('--site', default=PUBLIC, help='the viewer/ folder to serve')
q.add_argument('--out')
asyncio.run(main(q.parse_args()))
