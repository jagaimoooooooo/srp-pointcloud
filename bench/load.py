"""How the drawing slows down as the points grow (#168): the comparison data at full detail, side by side as 0, 1, 2 ... copies, in SRP, 3D Tiles and COPC.
Prints a table for the issue or the pull request, with the PC it was measured on.

The times of two PCs cannot be compared. What can be: the ratio to 3D Tiles, measured in the same run on the same PC, and the numbers of points and
tiles. Not a metric for adopting a change (docs/metrics.md): npm run metrics decides.

usage: python bench/load.py [--copies 0 1 2 4] [--runs 3] [--keys srp tiles copc] [--cpu-draw] [--size 900 700]
"""
import argparse, asyncio, hashlib, json, os, statistics, subprocess, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test'))
from playwright.async_api import async_playwright
from browser import WINDOWS_CHROME, PUBLIC

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = '''<!doctype html><meta charset="utf-8"><title>load</title><link rel="stylesheet" href="cesium/vendor/cesium/Widgets/widgets.css"><style>html,body,#v{margin:0;height:100%}</style><div id="v"></div>
<script>window.CESIUM_BASE_URL = 'cesium/vendor/cesium/';</script><script src="cesium/vendor/cesium/Cesium.js"></script><script type="module" src="load.mjs"></script>'''
NAME = {'srp': 'SRP', 'tiles': '3D Tiles', 'copc': 'COPC'}


async def one(p, port, spki, key, a):
    path = os.environ.get('CHROME') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
    angle = ['--use-angle=d3d11' if os.name == 'nt' else '--use-angle=default', '--enable-gpu'] if a.gpu else ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']  # as in bench/cesium.py
    browser = await p.chromium.launch(executable_path=path, args=[*angle, '--ignore-gpu-blocklist', f'--ignore-certificate-errors-spki-list={spki}'])
    try:
        page = await browser.new_page(viewport={'width': a.size[0], 'height': a.size[1]})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        # not part of the site
        await page.route('**/load.html*', lambda r: r.fulfill(body=PAGE, content_type='text/html'))
        await page.route('**/load.mjs', lambda r: r.fulfill(path=os.path.join(HERE, 'load.mjs'), content_type='text/javascript'))
        await page.goto(f'https://127.0.0.1:{port}/load.html?key={key}&copies={",".join(map(str, a.copies))}{"&gpu=1" if a.gpu else ""}')
        while not await page.evaluate('!!window.__result'):
            if errors:
                sys.exit(f'{key}: {errors[0]}')
            await asyncio.sleep(1)
        r = await page.evaluate('window.__result')
    finally:
        await browser.close()
    if r.get('error'):
        print(f'{NAME[key]}: {r["error"]}', file=sys.stderr, flush=True)
        if not r['steps']:
            sys.exit(1)
        a.copies = a.copies[:len(r['steps'])]  # the steps that were measured still count; the bigger ones are left out from here on
    return r


def table(got, a):
    """got: key -> runs. Medians, and the line ms = base + slope * points through the steps"""
    med = {k: [{f: statistics.median(r['steps'][i][f] for r in v) for f in ('points', 'tiles', 'mem', 'ms', 'p95')} for i in range(len(a.copies))] for k, v in got.items()}
    for i, n in enumerate(a.copies):
        if len({m[i]['points'] for m in med.values()}) > 1:
            sys.exit(f'{n} copies: the formats did not draw the same points: ' + ', '.join(f'{k} {m[i]["points"]:.0f}' for k, m in med.items()))
    env = next(iter(got.values()))[0]['env']
    commit = subprocess.run(['git', 'describe', '--always', '--dirty', '--exclude=*'], cwd=HERE, capture_output=True, text=True).stdout.strip()
    out = [f'環境：{env["renderer"]}、{env["os"]}、{env["cores"]}スレッド、{env["browser"]}、CesiumJS {env["cesium"]}、{env["view"]}画素、commit {commit}、{a.runs}回の中央値', '',
           '| 点数 | 形式 | 1フレーム ms | 遅いフレーム（95%点）ms | fps換算 | 3D Tilesとの比 | タイル | メモリ MB |', '| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |']
    ratio = lambda k, f: f'{f(med[k]) / f(med["tiles"]):.2f}' if 'tiles' in med else '—'
    for i in range(len(a.copies)):
        for k, m in med.items():
            s = m[i]
            out.append(f'| {s["points"] / 1e4:,.0f}万 | {NAME[k]} | {s["ms"]:.1f} | {s["p95"]:.1f} | {1000 / s["ms"]:.{0 if s["ms"] <= 100 else 1}f} | {ratio(k, lambda m: m[i]["ms"])} | {s["tiles"]:.0f} | {s["mem"]:.0f} |')
    if len(a.copies) > 1:
        fit = {k: statistics.linear_regression([s['points'] / 1e6 for s in m], [s['ms'] for s in m]) for k, m in med.items()}
        out += ['', '| 形式 | 100万点ごとに増える ms | 3D Tilesとの比 | 30 fpsで描ける点数の目安 |', '| --- | ---: | ---: | ---: |']
        for k, (slope, base) in fit.items():
            most = (1000 / 30 - base) / slope if slope > 0 else None
            out.append(f'| {NAME[k]} | {slope:.2f} | {slope / fit["tiles"][0]:.2f} | ' if 'tiles' in fit else f'| {NAME[k]} | {slope:.2f} | — | ')
            out[-1] += '— |' if most is None or most <= 0 else f'{most * 100:,.0f}万{"（測った範囲の外）" if most > max(s["points"] for s in med[k]) / 1e6 else ""} |'
    return '\n'.join(out)


def check_data():
    # another release of the data may have other tiles: the table would not say so
    for line in open(os.path.join(HERE, '..', 'scripts', 'demo-data.sha256'), encoding='utf-8'):
        want, name = line.split()
        path = os.path.join(PUBLIC, name)
        if name.endswith('.bin') and not (os.path.isfile(path) and hashlib.sha256(open(path, 'rb').read()).hexdigest() == want):
            sys.exit(f'viewer/{name} is missing or not the one of scripts/demo-data.sha256: gh release download shizuoka-data-v0.8.1 --dir viewer --pattern "*.bin" --clobber')


async def main(a):
    if not os.path.isfile(os.path.join(PUBLIC, 'cesium', 'vendor', 'cesium', 'Cesium.js')):
        sys.exit('viewer/cesium/vendor/ is missing: run npm run build:cesium first')
    check_data()
    server = subprocess.Popen(['node', os.path.join(HERE, 'h2.mjs'), PUBLIC], stdout=subprocess.PIPE, text=True)
    got = {k: [] for k in a.keys}
    try:
        port, spki = server.stdout.readline().strip(), server.stdout.readline().strip()
        async with async_playwright() as p:
            for i in range(a.runs):
                for k in a.keys[i % len(a.keys):] + a.keys[:i % len(a.keys)]:  # another one first in every run: a PC gets slower as it warms up
                    got[k].append(await one(p, port, spki, k, a))
                    print(json.dumps(got[k][-1], ensure_ascii=False), file=sys.stderr, flush=True)
    finally:
        server.terminate()
    sys.stdout.reconfigure(encoding='utf-8')  # the console of Windows cannot write all of the table otherwise
    print(table(got, a))


if __name__ == '__main__':
    q = argparse.ArgumentParser()
    q.add_argument('--copies', type=int, nargs='+', default=[0, 1, 2, 4], help='steps of the load, in copies of the 7.63 million points')
    q.add_argument('--runs', type=int, default=3)
    q.add_argument('--keys', nargs='+', default=list(NAME), choices=list(NAME))
    q.add_argument('--cpu-draw', dest='gpu', action='store_false', help='draw with SwiftShader on the CPU (default: the GPU of this PC)')
    q.add_argument('--size', type=int, nargs=2, default=[900, 700], metavar=('WIDTH', 'HEIGHT'))
    a = q.parse_args()
    a.copies = sorted(set(a.copies))
    asyncio.run(main(a))
