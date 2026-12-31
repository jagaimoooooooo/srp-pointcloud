"""How the drawing slows down as the points grow (#168): the comparison data at full detail, side by side as 0, 1, 2 ... copies, in SRP, 3D Tiles and COPC.
Prints a table for the issue or the pull request, with the PC it was measured on.

The times of two PCs cannot be compared. What can be: the ratio to 3D Tiles, measured in the same run on the same PC, and the numbers of points and
tiles. Not a metric for adopting a change (docs/metrics.md): npm run metrics decides.

usage: python bench/load.py [--copies 0 1 2 4] [--runs 3] [--keys srp tiles copc] [--cpu-draw] [--size 900 700]
"""
import argparse, asyncio, hashlib, json, os, re, shutil, statistics, subprocess, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test'))
from playwright.async_api import async_playwright, Error as PlaywrightError
from browser import WINDOWS_CHROME, PUBLIC

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = '''<!doctype html><meta charset="utf-8"><title>load</title><link rel="stylesheet" href="cesium/vendor/cesium/Widgets/widgets.css"><style>html,body,#v{margin:0;height:100%}</style><div id="v"></div>
<script>window.CESIUM_BASE_URL = 'cesium/vendor/cesium/';</script><script src="cesium/vendor/cesium/Cesium.js"></script><script type="module" src="load.mjs"></script>'''
NAME = {'srp': 'SRP', 'tiles': '3D Tiles', 'copc': 'COPC'}


async def one(p, port, spki, key, a):
    path = os.environ.get('CHROME') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None) or shutil.which('google-chrome') or shutil.which('chromium')
    angle = ['--use-angle=d3d11' if os.name == 'nt' else '--use-angle=default', '--enable-gpu'] if a.gpu else ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']  # as in bench/cesium.py
    r, browser = {'key': key, 'steps': [], 'env': None, 'error': None}, None
    try:
        browser = await p.chromium.launch(executable_path=path, args=[*angle, '--ignore-gpu-blocklist', f'--ignore-certificate-errors-spki-list={spki}'])
        page = await browser.new_page(viewport={'width': a.size[0], 'height': a.size[1]})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        # not part of the site
        await page.route('**/load.html*', lambda r: r.fulfill(body=PAGE, content_type='text/html'))
        await page.route('**/load.mjs', lambda r: r.fulfill(path=os.path.join(HERE, 'load.mjs'), content_type='text/javascript'))
        await page.goto(f'https://127.0.0.1:{port}/load.html?key={key}&copies={",".join(map(str, a.copies))}&frames={60 if a.gpu else 9}{"&gpu=1" if a.gpu else ""}', timeout=120000)  # the same frames, and so the same views, in every format
        seen, beat = time.time(), -1
        while not r['error']:
            # the steps are taken over one by one: what was measured is kept when a bigger step fails, even if the tab dies
            now = await asyncio.wait_for(page.evaluate('({ steps: window.__steps ?? [], env: window.__env ?? null, beat: window.__beat ?? 0, error: window.__result?.error, done: !!window.__result })'), 600)  # a frame that never ends answers nothing
            seen, beat = (seen if now['beat'] == beat else time.time()), now['beat']  # slow is fine, as long as frames go on
            r.update(steps=now['steps'], env=now['env'], error=now['error'] or (errors[0] if errors else 'no new frame in 600 s' if time.time() - seen > 600 else None))
            if now['done']:
                break
            await asyncio.sleep(1)
    except (PlaywrightError, asyncio.TimeoutError) as e:
        r['error'] = (str(e) or 'no answer in 600 s').splitlines()[0]
    finally:
        if browser and browser.is_connected():
            try:
                await asyncio.wait_for(browser.close(), 30)
            except (PlaywrightError, asyncio.TimeoutError):
                pass  # what was measured is worth more than a clean end
    return r


def table(got, a, commit, notes=()):
    """got: key -> runs, each with the steps it finished. Medians, the ratio to 3D Tiles of the same run, and the line ms = base + slope * points"""
    runs = range(max(len(v) for v in got.values()))
    step = lambda k, i, n: next((s for s in (got[k][i]['steps'] if i < len(got[k]) else []) if s['copies'] == n), None)
    both = lambda i: [n for n in a.copies if all(step(k, i, n) for k in got if i < len(got[k]) and len(got[k][i]['steps']) > 1)]  # the steps every format of a run finished: their lines are compared. One with fewer than two steps has no line
    line = lambda k, i: (lambda m: statistics.linear_regression([s['points'] / 1e6 for s in m], [s['ms'] for s in m]) if len(m) > 1 else None)([s for n in both(i) if (s := step(k, i, n))])
    ratio = lambda pairs: f'{statistics.median(x / y for x, y in pairs):.2f}' if pairs else '—'
    env = next(r['env'] for v in got.values() for r in v if r['env'])
    out = [f'環境：{env["renderer"]}、{env["os"]}、{env["cores"]}スレッド、{env["browser"]}、CesiumJS {env["cesium"]}、{env["view"]}画素、commit {commit}、中央値', *(f'注意：{x}' for x in notes), '',
           '| 点数 | 形式 | 1フレーム ms | ' + ('遅いフレーム（95%点）' if a.gpu else '最も遅いフレーム') + ' ms | fps換算 | 3D Tilesとの比 | タイル | メモリ MB | 回数 |', '| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |']
    for n in a.copies:
        at = {k: [s for i in runs if (s := step(k, i, n))] for k in got}
        for k, v in at.items():
            if v:
                s = {f: statistics.median(x[f] for x in v) for f in ('points', 'tiles', 'mem', 'ms', 'p95')}
                r = ratio([(x['ms'], y['ms']) for i in runs if (x := step(k, i, n)) and 'tiles' in got and (y := step('tiles', i, n))])
                out.append(f'| {s["points"] / 1e4:,.0f}万 | {NAME[k]} | {s["ms"]:.1f} | {s["p95"]:.1f} | {1000 / s["ms"]:.{0 if s["ms"] <= 100 else 1}f} | {r} | {s["tiles"]:.0f} | {s["mem"]:.0f} | {len(v)} |')
    fit = {k: [line(k, i) for i in runs] for k in got}
    if any(x for v in fit.values() for x in v):
        out += ['', '| 形式 | 100万点ごとに増える ms | 3D Tilesとの比 | 30 fpsで描ける点数の目安 |', '| --- | ---: | ---: | ---: |']
    for k, v in fit.items():
        if any(v):
            slope, base = statistics.median(x.slope for x in v if x), statistics.median(x.intercept for x in v if x)
            r = ratio([(x.slope, y.slope) for x, y in zip(v, fit.get('tiles', [])) if x and y and y.slope > 0])
            most = (1000 / 30 - base) / slope if slope > 0 else 0
            out.append(f'| {NAME[k]} | {slope:.2f} | {r} | ' + ('— |' if most <= 0 else f'{most * 100:,.0f}万{"（測った範囲の外）" if most > max(s["points"] for r in got[k] for s in r["steps"]) / 1e6 else ""} |'))
    return '\n'.join(out)


# the files of each format that load.mjs opens
FILES = {'srp': 'demo-srp.bin', 'tiles': 'tiles-meshopt-0.bin', 'copc': 'demo-copc.bin'}


def check_data(keys):
    """The files that are not the published ones: a rebuilt file may be measured, but the table has to say so"""
    other = []
    with open(os.path.join(HERE, '..', '.github', 'workflows', 'pages.yml'), encoding='utf-8') as h:
        tag = re.search(r'shizuoka-data-v[\d.]+\d', h.read())[0]
    for line in open(os.path.join(HERE, '..', 'scripts', 'demo-data.sha256'), encoding='utf-8'):
        want, name = line.split()
        path = os.path.join(PUBLIC, name)
        if name not in [FILES[k] for k in keys]:
            continue
        if not os.path.isfile(path):
            sys.exit(f'viewer/{name} is missing: gh release download {tag} --dir viewer --pattern {name}')
        with open(path, 'rb') as h:
            if hashlib.sha256(h.read()).hexdigest() != want:
                other.append(name)
    return [f'公開しているデータと違うファイルで測った（{"、".join(other)}）'] if other else []


async def main(a):
    if sys.version_info < (3, 10):
        sys.exit('Python 3.10 or newer is needed (statistics.linear_regression)')
    if not os.path.isfile(os.path.join(PUBLIC, 'cesium', 'vendor', 'cesium', 'Cesium.js')):
        sys.exit('viewer/cesium/vendor/ is missing: run npm run build:cesium first')
    notes, bad = check_data(a.keys), False
    try:
        commit = subprocess.run(['git', 'describe', '--always', '--dirty', '--exclude=*'], cwd=HERE, capture_output=True, text=True).stdout.strip() or '不明'
    except OSError:
        commit = '不明'
    server = subprocess.Popen(['node', os.path.join(HERE, 'h2.mjs'), PUBLIC], stdout=subprocess.PIPE, text=True)
    got = {k: [] for k in a.keys}
    try:
        port, spki = server.stdout.readline().strip(), server.stdout.readline().strip()
        if not spki:
            sys.exit('bench/h2.mjs did not start')
        async with async_playwright() as p:
            # another one first in every run: a PC gets slower as it warms up
            for i, k in ((i, k) for i in range(a.runs) for k in a.keys[i % len(a.keys):] + a.keys[:i % len(a.keys)]):
                r = await one(p, port, spki, k, a)
                print(json.dumps(r, ensure_ascii=False), file=sys.stderr, flush=True)
                got[k].append(r)
                if any(s['points'] != t['points'] for v in got.values() for x in v for s in x['steps'] for t in r['steps'] if s['copies'] == t['copies']):
                    r['error'], r['steps'] = 'ほかの形式と点数が違うので、この回の値は表に入れない。viewer/ のデータの組み合わせを確かめる', []
                if r['error']:  # stop, and show what was measured
                    if not any(x['steps'] for v in got.values() for x in v):
                        sys.exit(f'{NAME[k]}: {r["error"]}')
                    bad = True
                    notes.append(f'{i + 1}回目の {NAME[k]} が、{len(r["steps"])}段を測り終えた後に失敗したので、そこで止めた（{r["error"]}）')
                    break
    finally:
        server.terminate()
    sys.stdout.reconfigure(encoding='utf-8')  # the console of Windows cannot write all of the table otherwise
    print(table(got, a, commit, notes))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    q = argparse.ArgumentParser()
    q.add_argument('--copies', type=int, nargs='+', default=[0, 1, 2, 4], help='steps of the load, in copies of the 7.63 million points')
    q.add_argument('--runs', type=int, default=3)
    q.add_argument('--keys', nargs='+', default=list(NAME), choices=list(NAME))
    q.add_argument('--cpu-draw', dest='gpu', action='store_false', help='draw with SwiftShader on the CPU (default: the GPU of this PC)')
    q.add_argument('--size', type=int, nargs=2, default=[900, 700], metavar=('WIDTH', 'HEIGHT'))
    a = q.parse_args()
    a.copies, a.keys = sorted(set(a.copies)), list(dict.fromkeys(a.keys))
    if a.runs < 1 or a.copies[0] < 0:
        q.error('--runs must be 1 or more, and --copies 0 or more')
    asyncio.run(main(a))
