"""Cold start of every viewpoint with every method in a real browser, one JSON line each.

usage: python3 research/lod3d/bench.py dir scene [--net 20,50] [--views 0 3 ...] [--runs 1] [--out file.jsonl]
full: seconds until everything the method wants is there, base: until its coarse points are there, lost: % of the pixels of "now" that are missing
or lie more than 2 % farther away, judge: seconds of choosing nodes, reading back the depth image included
"""
import argparse, asyncio, json, os, shutil, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'test'))
from playwright.async_api import async_playwright
from browser import WINDOWS_CHROME

CHROME = os.environ.get('CHROME') or shutil.which('google-chrome') or shutil.which('chromium') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
CASES = [('now', '2'), ('now', '3'), ('first', '3'), ('rays', '2'), ('rays', '3'), ('depth', '3'), ('cells', '3'), ('both', '3')]


async def main(a):
    server = subprocess.Popen(['node', os.path.join(HERE, 'serve.mjs'), a.dir, '0'], stdout=subprocess.PIPE, text=True)
    try:
        url = server.stdout.readline().strip()
        n = len(json.load(open(os.path.join(HERE, 'views.json'), encoding='utf-8'))[a.scene]['views'])
        async with async_playwright() as p:
            browser = await p.chromium.launch(executable_path=CHROME, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            page = await browser.new_page(viewport={'width': 1280, 'height': 900})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            await page.goto(url + '?bench')
            await page.wait_for_function('window.poc', timeout=30000)
            for run in range(a.runs):
                for view in a.views or range(n):
                    for method, order in CASES:
                        if a.cases and method + order not in a.cases:
                            continue
                        r = await asyncio.wait_for(page.evaluate('o=>poc.measure(o)', {'scene': a.scene, 'view': view, 'method': method, 'order': order, 'net': [float(v) for v in a.net.split(',')]}), 120)
                        line = json.dumps({k: round(v, 4) if isinstance(v, float) else v for k, v in r.items()})
                        if a.out:
                            with open(a.out, 'a') as f:
                                f.write(line + '\n')
                        else:
                            print(line, flush=True)
                        if a.shots:
                            await page.screenshot(path=os.path.join(a.shots, f'{a.scene}-{view}-{method}{order}.png'))
            await browser.close()
            if errors:
                sys.exit('\n'.join(errors))
    finally:
        server.terminate()


q = argparse.ArgumentParser()
q.add_argument('dir')
q.add_argument('scene')
q.add_argument('--net', default='20,50')
q.add_argument('--views', nargs='+', type=int)
q.add_argument('--cases', nargs='+', help='for example now2 rays3; now has to come first')
q.add_argument('--runs', type=int, default=1)
q.add_argument('--out')
q.add_argument('--shots')
asyncio.run(main(q.parse_args()))
